#!/usr/bin/env node
// check-ai-notafter-single-producer: the deadline-shaped lifetime has ONE producer and ONE reader.
//
// This guard exists for two invariants that both lean on the same fact, and it lands BEFORE either
// of them, which is D9's fix order and not a preference.
//
// WHAT IT IS FOR, FIRST. D9-I5's first design routed `appendSemanticIndex` through
// `remainingLifetimeMs`, which THROWS on a backwards clock step, out of a call the module documents
// as best-effort and which `ai_chat_controller` awaits unguarded AFTER the SSE stream has ended. The
// one thing that mechanism must not do is add a failure mode to a path that runs when the client
// already has its answer, and it did. **That was caught by a human reading the design, and the
// answer to "caught by a human" is a build failure.** With this scan landed first, the same mistake
// is red before anybody argues about it.
//
// WHAT IT IS FOR, SECOND. D9-I2 closes this module's failure vocabulary against a written literal,
// and `tool_action_unavailable` is in that literal as DECLARED rather than blessed: its reason is
// that `remainingLifetimeMs` runs only on the review-hold path, whose sole producer of a
// `{notAfter}` lifetime is the extract controller's 428 mint, so neither of its throws is a store
// outage. A reason like that is a measurement with a date on it unless something holds it, and this
// is what holds it.
//
// THE DISTINCTION THAT MAKES THIS A RULE RATHER THAN A COUNT, and it is the whole of the design
// here. `notAfter:` appears at two production sites and only ONE of them produces a deadline. The
// other FORWARDS one: `'ttlMs' in response ? { ttlMs: response.ttlMs } : { notAfter: response.notAfter }`
// re-reads a deadline its caller already minted, and a rule that counted `notAfter:` would have had
// to either refuse that site or admit a second producer. So a site whose value is itself a
// `.notAfter` read is a forward, every forward is declared with its reason, and the census is held
// in BOTH directions: a declared site that stops existing is red too, because a census that only
// forbids goes green the moment its subject leaves. That is the failure mode the AI anchor census
// paid sixty drifted rows to learn.
//
// Three rules:
//
//   1. EXACTLY ONE PRODUCER, and it is the declared one. A second is the D9-I5 mistake.
//   2. EVERY OTHER `notAfter:` SITE IS A DECLARED FORWARD, held in both directions, or a declared
//      NON-LIFETIME field: a deadline stamped on a stored VALUE rather than handed to a writer,
//      which never reaches `resolveEntryLifetimeMs` and so never makes the thrower run.
//   3. EXACTLY ONE PRODUCTION CALLER of `remainingLifetimeMs`, and it is the declared one. This is
//      the half D9-I2's code-space reason rests on, and it is a different question from rule 1: a
//      caller could reach the thrower without constructing a lifetime at all.
//
// WHAT THIS CANNOT DO. It reads text, so it constrains construction and not behaviour: nothing here
// stops the ONE producer from being handed a deadline computed somewhere unreasonable, and nothing
// stops the one reader from being called on a path it has no business on, as long as it is called
// from the same line. The behavioural halves are D9-I5's spec and the lifetime-relations contract.
// Tests are deliberately out of subject: a spec calling `remainingLifetimeMs` directly is how its
// throw is witnessed at all, and counting those would have made the rule unsatisfiable by the only
// arrangement that proves it works.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one site that MINTS a deadline, and the one that reads it. */
export const PRODUCER = 'packages/ai/src/extraction/ai_extract_controller.ts'
export const READER = 'packages/ai/src/async/idempotency.ts'

/**
 * Every production site that mentions `notAfter:` other than the producer, with its reason.
 *
 * A row here says "this is a FORWARD, not a mint": it re-reads a deadline somebody else already
 * minted, so it adds no second clock and no second failure mode. Held in both directions.
 */
export const DECLARED_FORWARDS = Object.freeze({
  'packages/ai/src/extraction/ai_extract_controller.ts': [
    'the collect path hands `saveDurable` whichever lifetime shape its caller already built, so its ' +
      '`notAfter` is read off `response` rather than minted: one mint, two writes through it',
  ],
})


/**
 * Every production site that mints a `notAfter` which is NOT an entry lifetime, with its reason.
 *
 * THIS CENSUS EXISTS BECAUSE THE RULE WAS RED OVER ITS OWN SUBJECT. Rule 1 read every non-forward
 * `notAfter:` as a lifetime mint, and D9-I5 writes one onto a semantic-index ROW: that field never
 * becomes an `AiEntryLifetime`, never reaches `resolveEntryLifetimeMs`, and therefore never makes
 * `remainingLifetimeMs` run, which is the only thing this guard is about. The row's own write is a
 * plain `{ttlMs}` duration, which is exactly what D9-I5 requires. A guard that refuses the state it
 * exists to require is worse than no guard, and counting was the wrong shape here for the second
 * time in one pass.
 *
 * A row here says "this is a deadline on a VALUE, not a lifetime for a write". Held in both
 * directions, like the forwards: a declared site that stops minting is red, because a census that
 * only forbids goes green the moment its subject leaves.
 */
export const DECLARED_NON_LIFETIME = Object.freeze({
  'packages/ai/src/async/idempotency.ts': [
    'D9-I5 stamps `notAfter` on a semantic-index row inside `rememberShareable`, from the same clock ' +
      'read that wrote the answer the row addresses. It is a field on a stored value and not a ' +
      'lifetime handed to a writer: the row document is written under `{kind: content, lifetime: ' +
      '{ttlMs}}`, and routing it through a deadline is precisely the mistake D9-I5 was corrected for, ' +
      'because `remainingLifetimeMs` throws on a backwards clock step and that path is awaited ' +
      'unguarded after the SSE stream has ended.',
  ],
})

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * Every `notAfter:` site in a source, split into mints and forwards.
 *
 * A TYPE DECLARATION IS NEITHER, which this has to know: `AiEntryLifetime` carries
 * `{ readonly notAfter: number }` and a rule that read it as a mint would be red against the very
 * union that gives the shape a name. The test is the VALUE: `number` alone is a type annotation, a
 * value ending in `.notAfter` is a forward, anything else is a mint.
 *
 * THE VALUE STOPS AT `)` AND THE FIRST VERSION DID NOT, which a plant found before this guard ever
 * ran in anger. A PARAMETER annotation, `remainingLifetimeMs(notAfter: number, now: number)`, is
 * also neither, and without `)` in the exclusion class the capture ran past it and yielded
 * `number): Promise<void> {`, which is not the word `number` and was therefore read as a MINT. So
 * planting a second CALLER made rule 1 report a second PRODUCER that did not exist: the right run
 * for the wrong reason, which is the shape of a guard that reports on something other than its
 * subject.
 */
export function notAfterSites(source) {
  const bare = stripComments(source)
  const mints = []
  const forwards = []
  for (const hit of bare.matchAll(/notAfter:\s*([^,\n})]+)/g)) {
    const value = hit[1].trim()
    if (/^(?:number|string|boolean)$/.test(value)) continue
    if (/\.notAfter$/.test(value)) forwards.push(value)
    else mints.push(value)
  }
  return { mints, forwards }
}

/** Rule 1: exactly one producer, and it is the declared one. */
export function checkOneProducer(files) {
  const problems = []
  const producer = files.find((file) => file.path === PRODUCER)
  if (producer === undefined) {
    problems.push(
      `${PRODUCER} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing. It is the one site that mints a deadline-shaped lifetime.'
    )
    return problems
  }
  let total = 0
  const seenNonLifetime = new Set()
  for (const file of files) {
    const { mints } = notAfterSites(file.source)
    if (mints.length === 0) continue
    // A declared non-lifetime mint is not a lifetime producer and is not counted as one.
    if (file.path in DECLARED_NON_LIFETIME) {
      seenNonLifetime.add(file.path)
      continue
    }
    total += mints.length
    if (file.path !== PRODUCER) {
      problems.push(
        `${file.path}: mints a \`{notAfter}\` lifetime (${mints.join(', ')}) and the only site ` +
          `admitted to is ${PRODUCER}. A second deadline producer is D9-I5's own mistake: it puts ` +
          '`remainingLifetimeMs`, which throws on a backwards clock step, on whatever path this is, ' +
          'and the first design put it on one that is awaited unguarded after the response has gone.'
      )
    }
  }
  // Both directions, for the same reason the forwards are held both ways.
  for (const path of Object.keys(DECLARED_NON_LIFETIME)) {
    if (!seenNonLifetime.has(path)) {
      problems.push(
        `${path} is declared a non-lifetime \`notAfter\` mint and carries none. Either the field moved ` +
          'and this row moves with it, or it is gone and the row is a census outliving its subject.'
      )
    }
  }
  if (total === 0) {
    problems.push(
      `no \`{notAfter}\` mint anywhere in the scanned set. The review-hold deadline is the reason ` +
        'this shape exists, so zero mints means the hold stopped carrying one and this rule is now ' +
        'green over nothing. Move the rule with the mechanism rather than leaving it.'
    )
  } else if (total > 1) {
    problems.push(
      `${total} \`{notAfter}\` mint(s) across the scanned set and D9-I2's code-space reason admits ` +
        'exactly one. That reason is what lets `tool_action_unavailable` stay in a closed literal ' +
        'as declared rather than blessed.'
    )
  }
  return problems
}

/** Rule 2: every non-mint site is a declared forward, both directions. */
export function checkForwardsAreDeclared(files) {
  const problems = []
  const seen = new Set()
  for (const file of files) {
    const { forwards } = notAfterSites(file.source)
    if (forwards.length === 0) continue
    seen.add(file.path)
    if (!(file.path in DECLARED_FORWARDS)) {
      problems.push(
        `${file.path}: forwards a \`notAfter\` (${forwards.join(', ')}) and is not a declared ` +
          'forward. A forward adds no second clock, so it is admitted, but it is admitted BY NAME ' +
          'with the reason written down, because a rule that silently allowed any `x.notAfter` ' +
          'would allow a mint dressed as one.'
      )
    }
  }
  for (const path of Object.keys(DECLARED_FORWARDS)) {
    if (!seen.has(path)) {
      problems.push(
        `${path} is declared a \`notAfter\` forward and carries none. Either the forward moved and ` +
          'this row moves with it, or it is gone and the row is a census outliving its subject.'
      )
    }
  }
  return problems
}

/** Rule 3: exactly one production caller of the thrower, and it is the declared one. */
export function checkOneReader(files) {
  const problems = []
  const reader = files.find((file) => file.path === READER)
  if (reader === undefined) {
    problems.push(
      `${READER} is not in the scanned set, so this guard would report OK having examined nothing. ` +
        'It owns `remainingLifetimeMs`.'
    )
    return problems
  }
  let total = 0
  for (const file of files) {
    const bare = stripComments(file.source)
    // The declaration is not a call. `export function remainingLifetimeMs(` is skipped by requiring
    // that the name is not preceded by `function `.
    const calls = [...bare.matchAll(/(?<!function\s)\bremainingLifetimeMs\(/g)]
    if (calls.length === 0) continue
    total += calls.length
    if (file.path !== READER) {
      problems.push(
        `${file.path}: calls \`remainingLifetimeMs(\` ${calls.length} time(s) and the only ` +
          `production caller admitted to is ${READER}. That function THROWS on a backwards clock ` +
          'step, so a new caller is a new failure mode, and D9-I5 is the case where the path it was ' +
          'added to is awaited unguarded after the client already has its answer.'
      )
    }
  }
  if (total !== 1) {
    problems.push(
      `${total} production call(s) of \`remainingLifetimeMs(\` and exactly one is admitted. Zero ` +
        'means the resolver stopped reading a deadline and this rule is green over nothing; more ' +
        "than one means D9-I2's reason for admitting `tool_action_unavailable` no longer holds."
    )
  }
  return problems
}

/** All three rules over one corpus. */
export function auditNotAfter(files) {
  return [
    ...checkOneProducer(files),
    ...checkForwardsAreDeclared(files),
    ...checkOneReader(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D9-I2, D9-I5)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditNotAfter(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-notafter-single-producer: ${problems.length} violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-notafter-single-producer: OK (${files.length} AI source file(s); one deadline mint, ` +
      `${Object.keys(DECLARED_FORWARDS).length} declared forward(s) and ` +
      `${Object.keys(DECLARED_NON_LIFETIME).length} declared non-lifetime mint(s), held both ways, ` +
      'one reader).'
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

  const producer = (body) => ({ path: PRODUCER, source: body })
  const reader = (body) => ({ path: READER, source: body })
  const goodProducer = producer(
    '    const challenge = {\n      notAfter: minted.expiresAt,\n    }\n' +
      "    const forwarded = 'ttlMs' in response ? { ttlMs: response.ttlMs } : { notAfter: response.notAfter }\n"
  )
  const goodReader = reader(
    'export function remainingLifetimeMs(notAfter: number, now: number): number {\n' +
      '  return notAfter - now\n}\n' +
      "type AiEntryLifetime = { readonly ttlMs: number } | { readonly notAfter: number }\n" +
      // The declared NON-LIFETIME mint, which the clean fixture has to carry because rule 1 holds
      // that census in both directions. Without it the fixture describes a tree where D9-I5's row
      // stamp has been deleted, and every case over the clean corpus fails for that reason rather
      // than for the one it is testing.
      '  const entry = { ...draft, notAfter: stampedAt + options.ttlMs }\n' +
      "  return 'ttlMs' in lifetime ? lifetime.ttlMs : remainingLifetimeMs(lifetime.notAfter, Date.now())\n"
  )
  const clean = [goodProducer, goodReader]

  check('the clean corpus passes every rule', auditNotAfter(clean).length === 0)

  // The splitter, which every rule rests on.
  check(
    'a type annotation is neither a mint nor a forward',
    notAfterSites('type T = { readonly notAfter: number }').mints.length === 0 &&
      notAfterSites('type T = { readonly notAfter: number }').forwards.length === 0
  )
  check(
    'a value ending in .notAfter is a forward',
    notAfterSites('x = { notAfter: response.notAfter }').forwards.length === 1
  )
  check(
    'any other value is a mint',
    notAfterSites('x = { notAfter: minted.expiresAt }').mints.length === 1
  )
  check(
    'a mention in a COMMENT is neither',
    notAfterSites('// notAfter: minted.expiresAt\n').mints.length === 0
  )
  check(
    'A PARAMETER ANNOTATION IS NEITHER, which a plant found the hard way',
    notAfterSites('function f(notAfter: number, now: number): number {\n').mints.length === 0
  )

  // Rule 1.
  check('one mint passes', checkOneProducer(clean).length === 0)
  check(
    '1 A SECOND MINT IN ANOTHER FILE FAILS, which is the D9-I5 mistake',
    checkOneProducer([
      ...clean,
      { path: 'packages/ai/src/async/semantic_cache.ts', source: 'x = { notAfter: now + ttl }\n' },
    ]).some((p) => p.includes('semantic_cache.ts'))
  )
  check(
    '1 a second mint in the SAME file fails on the count',
    checkOneProducer([
      producer(goodProducer.source + 'y = { notAfter: other.expiresAt }\n'),
      goodReader,
    ]).some((p) => p.includes('2 `{notAfter}` mint(s)'))
  )
  check(
    '1 ANTI-INERT: zero mints fails rather than passing over nothing',
    checkOneProducer([producer('const x = 1\n'), goodReader]).some((p) =>
      p.includes('no `{notAfter}` mint')
    )
  )
  check(
    '1 the producer file missing from the set fails',
    checkOneProducer([goodReader]).some((p) => p.includes('examined nothing'))
  )

  // Rule 2.
  check('the declared forward passes', checkForwardsAreDeclared(clean).length === 0)
  check(
    '2 an UNDECLARED forward fails',
    checkForwardsAreDeclared([
      ...clean,
      { path: 'packages/ai/src/chat/x.ts', source: 'x = { notAfter: held.notAfter }\n' },
    ]).some((p) => p.includes('not a declared'))
  )
  check(
    '2 BOTH DIRECTIONS: a declared forward that carries none fails',
    checkForwardsAreDeclared([producer('x = { notAfter: minted.expiresAt }\n'), goodReader]).some(
      (p) => p.includes('carries none')
    )
  )

  // Rule 3.
  check('one caller passes', checkOneReader(clean).length === 0)
  check(
    '3 A SECOND CALLER IN ANOTHER FILE FAILS, which is what this guard was written for',
    checkOneReader([
      ...clean,
      {
        path: 'packages/ai/src/async/semantic_cache.ts',
        source: 'const ttl = remainingLifetimeMs(row.notAfter, Date.now())\n',
      },
    ]).some((p) => p.includes('semantic_cache.ts'))
  )
  check(
    '3 the DECLARATION is not a call',
    checkOneReader([
      goodProducer,
      reader('export function remainingLifetimeMs(a: number, b: number) {\n  return a - b\n}\n'),
    ]).some((p) => p.includes('0 production call(s)'))
  )
  check(
    '3 ANTI-INERT: zero callers fails',
    checkOneReader([goodProducer, reader('const x = 1\n')]).some((p) =>
      p.includes('0 production call(s)')
    )
  )
  check(
    '3 the reader file missing from the set fails',
    checkOneReader([goodProducer]).some((p) => p.includes('examined nothing'))
  )
  check(
    '3 a call in a COMMENT is not a call',
    checkOneReader([goodProducer, reader(goodReader.source + '// remainingLifetimeMs(a, b)\n')])
      .length === 0
  )

  check(
    'the rules report together',
    // THREE, AND I EXPECTED FOUR. Rule 1 reports the missing producer file, rule 2 reports the
    // declared forward that is gone, and rule 3 reports the missing reader file and then RETURNS,
    // so its zero-caller count is never reached. Written down rather than adjusted to, because the
    // whole value of this assertion is that the number is derived from running it: a count I had
    // reasoned to would have been wrong here in the direction that looks right.
    auditNotAfter([]).length === 3
  )

  console.log(`check-ai-notafter-single-producer self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
