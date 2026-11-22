#!/usr/bin/env node
// check-ai-rate-limit-fingerprints: what feeds a bucket is a PRODUCER CALL, and the one producer
// built on caller input bounds only the operation that needs it.
//
// D8-I1 (P1) of `14-companion.md`: "A request-rate bound is a property of the operation, its policy
// is a constructor field the limiter cannot be built without, and its bucket is a value the caller
// cannot produce."
//
// WHAT THE TYPE ALREADY DOES, so this guard does not claim it. `AiRateLimitFingerprint` is a
// branded `string` over a `unique symbol` that `cost/ai_rate_limiter.ts` does not export, so
// `fingerprint: sessionId` is a compile error and no module outside that one can write the type
// down, let alone build a value of it. `check-ai-companion-brands.mjs` owns the cast that escapes
// it. Neither half needs a scan and neither is repeated here.
//
// WHAT NO TYPE REACHES is the thing P1's own honesty bound names: a brand forces a derivation's
// SHAPE and never its PROVENANCE. `presentedSessionFingerprint(headerValue)` compiles and brands a
// value that arrived in a request header, which is precisely why the tenant-wide bucket is the
// primary bound rather than the second one. This file is the rule that keeps that residue from
// spreading.
//
// Three rules:
//
//   1. WHAT FEEDS A BUCKET IS A PRODUCER CALL. A `fingerprint:` property inside a `.check(`
//      argument must be one of the declared producers applied to something, not a bare identifier
//      and not a member expression. That is weaker than the brand and catches a different thing:
//      the brand stops a `string` arriving, and this stops a BRANDED value being carried in a
//      variable from somewhere a reader cannot see, which is how `provider.keyFingerprint ??
//      provider.name` came to live at five call sites with the type system silent about all five.
//   2. THE PRODUCER SET IS CLOSED AND REACHED, in both directions. Every declared producer is
//      exported by the mint module and called from outside it, and the mint module declares no
//      other function returning the brand. A fifth producer added without a row here is the one
//      way to reintroduce an unvetted derivation, and a declared producer nothing calls is a
//      derivation the package no longer performs.
//   3. THE UNTRUSTED PRODUCER IS CONFINED TO ITS OPERATION. `presentedSessionFingerprint` may feed
//      `companion_handoff` and nothing else. It is the one producer whose input is caller-supplied,
//      so using it anywhere else is a bound that an attacker escapes by changing a header, and the
//      whole reason it is tolerated for that one op is that the tenant-wide bucket is consulted
//      first and bounds the route regardless.
//
// WHAT THIS CANNOT DO, in those words. It reads text in a window around each `.check(`, so a call
// assembled through a helper or a variable holding a producer's answer is invisible to rule 1, and
// what that author gets is a line that reads as a lie in any diff. Rule 3 keys on the op LITERAL,
// so a call whose `op:` is a variable is reported as undecidable rather than passed over, which is
// the posture `check-ai-wire-bound.mjs`'s own derived corpus already takes. And none of the three
// says a derivation is a GOOD bucket for its operation; that judgement is in the producers'
// docblocks and in the invariant.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the brand and every producer of it. */
export const MINT_MODULE = 'packages/ai/src/cost/ai_rate_limiter.ts'

/** The brand itself, named so rule 2 can hold the mint module's own declarations. */
export const BRAND = 'AiRateLimitFingerprint'

/**
 * Every sanctioned producer, and what each one is derived from.
 *
 * `trusted` is the field that matters and it is not decoration: it records whether the value the
 * producer brands can be chosen by the caller whose request is being bounded. Three of the four are
 * server-derived, and the fourth is the residue P1's honesty bound names. Rule 3 is what stops that
 * fourth one spreading.
 */
export const PRODUCERS = Object.freeze([
  Object.freeze({
    name: 'providerKeyFingerprint',
    trusted: true,
    what: "the BYOK provider key, or the provider's name when one key is shared",
  }),
  Object.freeze({
    name: 'tenantWideFingerprint',
    trusted: true,
    what: 'a constant, so there is nothing in it to vary',
  }),
  Object.freeze({
    name: 'presentedSessionFingerprint',
    trusted: false,
    confinedTo: 'companion_handoff',
    what: 'the session id the caller PRESENTED in a request header',
  }),
  // P3 LANDED IT WITH ITS CALLER, which is the ordering this comment used to predict. Written into
  // this table against the tree as P1 left it, rule 2's reached arm went red saying the derivation
  // happens nowhere: that is the guard catching its own author, and it is why the producer was
  // withdrawn from P1's commit rather than shipped unused. The attach's bucket is what reads it.
  Object.freeze({
    name: 'principalFingerprint',
    trusted: true,
    what: "a MAC over the tenant and the principal, keyed with the host's APP_KEY",
  }),
])

/**
 * The member expressions rule 1 admits, each one a getter whose body IS a producer call.
 *
 * WHY AN EXEMPTION LIST AND NOT A WEAKER RULE 1. The first version of rule 1 refused every member
 * expression, exactly as P1 words it, and it went red at two real call sites:
 * `this.deps.ingestion.providerFingerprint` and `this.deps.retrieval.providerFingerprint`. Both
 * getters are a one-line delegation to `providerKeyFingerprint`, so the derivation is vetted and
 * what rule 1 was reporting was the SHAPE of the reference rather than the provenance of the value.
 * Weakening rule 1 to admit any member expression would have given back the whole rule, since
 * `provider.keyFingerprint ?? provider.name` is a member expression too.
 *
 * So the exemption is a declaration this guard CHECKS, in both directions: the named member must
 * exist in the named file and its body must call the named producer, and a declared delegate whose
 * body stops delegating is a finding. That is strictly stronger than an allowlist of paths and it
 * is the same arrangement `check-ai-wire-bound.mjs` uses for its ledger: a row is an argument a
 * reader can check rather than a hole.
 */
export const DELEGATES = Object.freeze([
  Object.freeze({
    member: 'providerFingerprint',
    file: 'packages/ai/src/retrieval/embedding_ingestion_service.ts',
    producer: 'providerKeyFingerprint',
  }),
  Object.freeze({
    member: 'providerFingerprint',
    file: 'packages/ai/src/retrieval/retrieval_service.ts',
    producer: 'providerKeyFingerprint',
  }),
])

/** Blank comments and string contents, so prose and a corpus row are never findings. */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (hit) => ' '.repeat(hit.length))
    .replace(/`(?:\\[\s\S]|[^\\`])*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/'(?:\\.|[^\\'])*'/g, (hit) => ' '.repeat(hit.length))
    .replace(/"(?:\\.|[^\\"])*"/g, (hit) => ' '.repeat(hit.length))
}

/**
 * Every `.check(` call in a file, as `{ line, args }` where `args` is the argument text read to the
 * matching paren.
 *
 * Balanced rather than line-wise, because every real call in this package spans four or five lines
 * and a line-wise reader would see `fingerprint:` with no `.check(` anywhere near it.
 */
export function checkCalls(source) {
  const calls = []
  const text = stripCommentsAndStrings(source)
  const needle = '.check('
  let at = text.indexOf(needle)
  while (at >= 0) {
    const open = at + needle.length - 1
    let depth = 0
    let end = -1
    for (let i = open; i < text.length; i += 1) {
      if (text[i] === '(') depth += 1
      if (text[i] === ')') {
        depth -= 1
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    const args = text.slice(open + 1, end < 0 ? text.length : end)
    calls.push({ line: text.slice(0, at).split('\n').length, args, raw: source })
    at = text.indexOf(needle, end < 0 ? at + needle.length : end)
  }
  return calls
}

/** Rule 1: a `fingerprint:` property inside a `.check(` argument is a producer call. */
export function checkFingerprintsAreProduced(files) {
  const problems = []
  const names = PRODUCERS.map((row) => row.name)
  for (const file of files) {
    if (file.path === MINT_MODULE) continue
    for (const call of checkCalls(file.source)) {
      const match = /fingerprint:\s*([^,\n]*)/.exec(call.args)
      if (match === null) continue
      const value = match[1].trim()
      if (value.length === 0) continue
      if (names.some((name) => value.startsWith(`${name}(`))) continue
      // A declared delegate, whose body rule 4 holds against its producer.
      if (DELEGATES.some((row) => value.endsWith(`.${row.member}`))) continue
      problems.push(
        `${file.path}:${call.line} feeds a rate-limit bucket with \`${value}\`, which is not a ` +
          `producer call. The declared producers are ${names.join(', ')}. A bare identifier or a ` +
          `member expression is how the by-hand convention \`provider.keyFingerprint ?? ` +
          `provider.name\` came to live at five call sites with nothing holding any of them, and ` +
          `it is how a value derived somewhere a reader cannot see reaches a key. A getter that ` +
          `delegates to a producer is admitted through a DELEGATES row, which this guard checks.`
      )
    }
  }
  return problems
}

/** Rule 2: the producer set is closed and every member is reached. Both directions. */
export function checkProducerSetIsClosed(files) {
  const problems = []
  const mint = files.find((file) => file.path === MINT_MODULE)
  if (mint === undefined) {
    problems.push(
      `${MINT_MODULE} is not in the scanned set, so rules 2 and 3 have no subject and this guard ` +
        'would report OK over a package whose bucket keys come from anywhere. Either the module ' +
        'moved, in which case MINT_MODULE moves with it in the same commit, or it is unstaged.'
    )
    return problems
  }
  const mintSource = stripCommentsAndStrings(mint.source)

  for (const row of PRODUCERS) {
    if (!new RegExp(`export function ${row.name}\\(`).test(mintSource)) {
      problems.push(
        `${MINT_MODULE} does not export \`${row.name}\`, so a producer this guard admits does not ` +
          'exist. Either it was renamed, in which case its PRODUCERS row moves with it, or it is ' +
          'gone and the row is stale: a rule admitting a producer nobody can call is a rule about ' +
          'nothing.'
      )
      continue
    }
    const callers = files.filter(
      (file) =>
        file.path !== MINT_MODULE && stripCommentsAndStrings(file.source).includes(`${row.name}(`)
    )
    if (callers.length === 0) {
      problems.push(
        `\`${row.name}\` has no caller outside ${MINT_MODULE}, so the derivation it performs ` +
          `(${row.what}) happens nowhere. A producer the package no longer uses should be deleted ` +
          'with its row, not left as a sanctioned way to build a key.'
      )
    }
  }

  // The closing direction: no other function in the mint module answers the brand.
  const declared = [
    ...mintSource.matchAll(new RegExp(`export function (\\w+)\\([^)]*\\):\\s*${BRAND}\\b`, 'g')),
  ]
  for (const hit of declared) {
    if (PRODUCERS.some((row) => row.name === hit[1])) continue
    problems.push(
      `${MINT_MODULE} exports \`${hit[1]}\`, which returns ${BRAND} and is not a declared ` +
        'producer. A fifth producer is the one way to reintroduce an unvetted derivation while ' +
        'every other rule here stays green, so it is admitted by a row in PRODUCERS saying what it ' +
        'is derived from and whether a caller can choose that value, or it is a finding.'
    )
  }
  return problems
}

/** Rule 3: the one producer built on caller input feeds only the operation that needs it. */
export function checkUntrustedProducerIsConfined(files) {
  const problems = []
  const untrusted = PRODUCERS.filter((row) => row.trusted === false)
  for (const file of files) {
    if (file.path === MINT_MODULE) continue
    for (const call of checkCalls(file.source)) {
      const fingerprint = /fingerprint:\s*([^,\n]*)/.exec(call.args)
      if (fingerprint === null) continue
      const row = untrusted.find((producer) =>
        fingerprint[1].trim().startsWith(`${producer.name}(`)
      )
      if (row === undefined) continue

      // The op literal. A `.check(` whose op is a variable cannot be decided, and saying so is the
      // answer that keeps this rule from being decorative.
      const op = /op:\s*([^,\n]*)/.exec(call.args)
      const opText = op === null ? '' : op[1].trim()
      // THE MAP CARRIES EVERY COMPANION OP AND NOT ONLY THE TWO THIS RULE ADMITS, which is the
      // difference between deciding and shrugging. P3 adds `companion_attach`, and an op this
      // mapping did not know came back as "cannot decide" from the branch below: that reads as a
      // rule being careful and is actually a rule declining to answer at the one call site where
      // an untrusted producer would be out of its confinement. A literal it knows is a literal it
      // judges.
      const OPS = {
        AI_COMPANION_RATE_LIMIT_OP: 'companion_handoff',
        AI_COMPANION_TENANT_RATE_LIMIT_OP: 'companion_handoff_tenant',
        AI_COMPANION_ATTACH_RATE_LIMIT_OP: 'companion_attach',
      }
      const literal = Object.hasOwn(OPS, opText)
      if (!literal) {
        problems.push(
          `${file.path}:${call.line} feeds \`${row.name}\` to a \`.check(\` whose \`op:\` is ` +
            `\`${opText || '(absent)'}\`, which this rule cannot decide. That producer brands ` +
            `${row.what}, so which operation it bounds is the whole question: name the op through ` +
            'its constant so a reader and this rule see the same thing.'
        )
        continue
      }
      const opName = OPS[opText]
      if (opName === row.confinedTo) continue
      problems.push(
        `${file.path}:${call.line} feeds \`${row.name}\` to the \`${opName}\` bucket, and it may ` +
          `only feed \`${row.confinedTo}\`. It brands ${row.what}, so a caller escapes this bound ` +
          'by changing a header, and the only reason it is tolerated at all is that the ' +
          'tenant-wide bucket is consulted first and bounds the route whatever the header says.'
      )
    }
  }
  return problems
}

/**
 * Rule 4: every declared delegate exists and its body calls the producer it claims.
 *
 * This is what makes rule 1's exemption an argument rather than a hole. Held in both directions: a
 * row naming a member the file does not have is stale, and a member whose body no longer calls its
 * producer is a delegate that has stopped delegating while rule 1 keeps admitting it at every call
 * site, which is the quietest way back into the defect.
 */
export function checkDelegatesStillDelegate(files) {
  const problems = []
  for (const row of DELEGATES) {
    const file = files.find((entry) => entry.path === row.file)
    if (file === undefined) {
      problems.push(
        `${row.file} is not in the scanned set, so the delegate \`${row.member}\` that rule 1 ` +
          'admits is held by nothing. Either the module moved, in which case its DELEGATES row ' +
          'moves with it in the same commit, or the row is stale: an exemption nobody checks is ' +
          'exactly the hole the row exists to avoid being.'
      )
      continue
    }
    const source = stripCommentsAndStrings(file.source)
    const at = source.indexOf(`get ${row.member}(`)
    if (at < 0) {
      problems.push(
        `${row.file} does not declare \`get ${row.member}()\`, so rule 1 admits a member ` +
          'expression this guard can no longer verify. Delete the DELEGATES row with the getter.'
      )
      continue
    }
    // The body, read to the matching brace past the parameter list, so a producer call elsewhere in
    // the module is not mistaken for this getter delegating.
    const open = source.indexOf('{', source.indexOf(')', at))
    let depth = 0
    let end = -1
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === '{') depth += 1
      if (source[i] === '}') {
        depth -= 1
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    const body = source.slice(open, end < 0 ? source.length : end)
    if (body.includes(`${row.producer}(`)) continue
    problems.push(
      `${row.file}: \`get ${row.member}()\` does not call \`${row.producer}\`, so it is admitted ` +
        'at every `.check(` call site as a vetted derivation while performing some other one. ' +
        'That is the quietest way back into D8-I1: the brand is satisfied by whatever the getter ' +
        'asserts, and rule 1 stops looking the moment the reference is a declared delegate.'
    )
  }
  return problems
}

/** All four rules. */
export function auditRateLimitFingerprints(files) {
  return [
    ...checkFingerprintsAreProduced(files),
    ...checkProducerSetIsClosed(files),
    ...checkUntrustedProducerIsConfined(files),
    ...checkDelegatesStillDelegate(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D8-I1)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditRateLimitFingerprints(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-rate-limit-fingerprints: ${problems.length} D8-I1 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const calls = files.reduce((total, file) => total + checkCalls(file.source).length, 0)
  console.log(
    `check-ai-rate-limit-fingerprints: OK (${files.length} file(s); ${PRODUCERS.length} declared ` +
      `producer(s), each exported by ${MINT_MODULE} and reached, ${calls} \`.check(\` call(s) fed ` +
      'by a producer, and the one untrusted producer confined to companion_handoff).'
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

  // A mint carrying all four producers, which rule 2 requires to exist.
  const mintBody = PRODUCERS.map(
    (row) => `export function ${row.name}(x: string): ${BRAND} {\n  return x as ${BRAND}\n}`
  ).join('\n')
  const mint = (body = mintBody) => ({ path: MINT_MODULE, source: body })
  // Callers for each producer, so rule 2's reached arm is satisfied.
  const callers = {
    path: 'packages/ai/src/chat/ai_chat_controller.ts',
    source: PRODUCERS.map((row) => `void ${row.name}('x')`).join('\n'),
  }
  // The declared delegates, so rule 4 has its subject. Every case below carries them, because a
  // fixture missing them measures rule 4's absence arm instead of the rule under test.
  const delegate = (row, body) => ({
    path: row.file,
    source: `class X {\n  get ${row.member}(): F {\n    ${body}\n  }\n}\n`,
  })
  const goodDelegates = DELEGATES.map((row) =>
    delegate(row, `return ${row.producer}(this.deps.provider)`)
  )
  const site = (body) => ({
    path: 'packages/ai/src/companion/ai_companion_controller.ts',
    source: body,
  })
  const corpus = (...extra) => [mint(), callers, ...goodDelegates, ...extra]

  const handoff = (fingerprint, op = 'AI_COMPANION_RATE_LIMIT_OP') =>
    site(
      `await this.deps.rateLimiter.check({\n  op: ${op},\n  tenantId: tenant.id,\n` +
        `  fingerprint: ${fingerprint},\n})\n`
    )

  check(
    'the clean corpus passes',
    auditRateLimitFingerprints(corpus(handoff('presentedSessionFingerprint(sessionId)'))).length ===
      0
  )

  // Rule 1.
  check(
    'THE SHIPPED DEFECT FAILS: a bare identifier as the bucket',
    auditRateLimitFingerprints(corpus(handoff('sessionId'))).some(
      (p) => p.includes('not a') && p.includes('producer call')
    )
  )
  check(
    'a MEMBER EXPRESSION fails, which is the five-call-site convention',
    auditRateLimitFingerprints(corpus(handoff('provider.keyFingerprint ?? provider.name'))).some(
      (p) => p.includes('producer call')
    )
  )
  check(
    'a producer call with an argument EXPRESSION is fine',
    auditRateLimitFingerprints(
      corpus(
        handoff('providerKeyFingerprint(selection.provider)', 'AI_COMPANION_TENANT_RATE_LIMIT_OP')
      )
    ).length === 0
  )
  check(
    'a `.check(` with no fingerprint at all is not this rule subject',
    auditRateLimitFingerprints(
      corpus(site('await other.check({ op: AI_COMPANION_RATE_LIMIT_OP })\n'))
    ).length === 0
  )
  check(
    'the call is read PAST newlines, since every real one spans five lines',
    checkCalls('x.check({\n  op: A,\n  tenantId: t,\n  fingerprint: f(1),\n})\n')[0].args.includes(
      'fingerprint: f(1)'
    )
  )
  check(
    'a fingerprint in a COMMENT is not a bucket',
    auditRateLimitFingerprints(corpus(site('// fingerprint: sessionId inside a check( call\n')))
      .length === 0
  )
  check(
    'a fingerprint in a STRING is not a bucket, which the mutant corpus needs',
    auditRateLimitFingerprints(
      corpus({
        path: 'packages/ai/src/companion/x.ts',
        source: "const row = 'rateLimiter.check({ fingerprint: sessionId })'\n",
      })
    ).length === 0
  )

  // Rule 2, both directions.
  check(
    'BOTH DIRECTIONS: a declared producer the mint does not export fails',
    auditRateLimitFingerprints([
      mint(mintBody.replace(`export function ${PRODUCERS[1].name}`, 'function notExported')),
      callers,
      ...goodDelegates,
      handoff('presentedSessionFingerprint(sessionId)'),
    ]).some((p) => p.includes('does not export') && p.includes(PRODUCERS[1].name))
  )
  check(
    'a declared producer nothing calls fails',
    auditRateLimitFingerprints([
      mint(),
      {
        path: callers.path,
        source: PRODUCERS.slice(0, PRODUCERS.length - 1)
          .map((row) => `void ${row.name}('x')`)
          .join('\n'),
      },
      ...goodDelegates,
    ]).some((p) => p.includes('has no caller outside'))
  )
  check(
    'A FIFTH PRODUCER NOBODY DECLARED FAILS, which is the one route back',
    auditRateLimitFingerprints([
      mint(
        `${mintBody}\nexport function sessionFingerprint(h: string): ${BRAND} {\n  return h as ${BRAND}\n}`
      ),
      callers,
      ...goodDelegates,
      handoff('presentedSessionFingerprint(sessionId)'),
    ]).some((p) => p.includes('sessionFingerprint') && p.includes('not a declared'))
  )

  // Rule 3.
  check(
    'THE UNTRUSTED PRODUCER ON THE WRONG OP FAILS',
    auditRateLimitFingerprints(
      corpus(handoff('presentedSessionFingerprint(sessionId)', 'AI_COMPANION_TENANT_RATE_LIMIT_OP'))
    ).some((p) => p.includes('may ') && p.includes('only feed'))
  )
  check(
    'a TRUSTED producer on either op is fine, so rule 3 is not a blanket rule',
    auditRateLimitFingerprints(
      corpus(handoff('tenantWideFingerprint()', 'AI_COMPANION_TENANT_RATE_LIMIT_OP'))
    ).length === 0
  )
  check(
    'THE UNTRUSTED PRODUCER ON THE ATTACH OP FAILS TOO, which is the op P3 added',
    auditRateLimitFingerprints(
      corpus(handoff('presentedSessionFingerprint(sessionId)', 'AI_COMPANION_ATTACH_RATE_LIMIT_OP'))
    ).some((p) => p.includes('companion_attach') && p.includes('only feed'))
  )
  check(
    'and the TRUSTED one is admitted there, since the attach has a principal',
    auditRateLimitFingerprints(
      corpus(handoff('principalFingerprint(auth.userMac)', 'AI_COMPANION_ATTACH_RATE_LIMIT_OP'))
    ).length === 0
  )
  check(
    'an UNDECIDABLE op is reported rather than passed over',
    auditRateLimitFingerprints(
      corpus(handoff('presentedSessionFingerprint(sessionId)', 'params.op'))
    ).some((p) => p.includes('cannot decide'))
  )

  // Anti-inert.
  check(
    'ANTI-INERT: the mint missing fails rather than passing over nothing',
    auditRateLimitFingerprints([
      callers,
      ...goodDelegates,
      handoff('presentedSessionFingerprint(s)'),
    ]).some((p) => p.includes('rules 2 and 3 have no subject'))
  )
  // Rule 4, which is what makes rule 1's exemption an argument rather than a hole.
  check(
    'A DELEGATE IS ADMITTED at a call site, which is the two real retrieval sites',
    auditRateLimitFingerprints(
      corpus(
        handoff('this.deps.ingestion.providerFingerprint', 'AI_COMPANION_TENANT_RATE_LIMIT_OP')
      )
    ).length === 0
  )
  check(
    'A DELEGATE THAT STOPS DELEGATING FAILS, which is the quietest way back in',
    auditRateLimitFingerprints([
      mint(),
      callers,
      delegate(DELEGATES[0], 'return this.deps.provider.keyFingerprint ?? this.deps.provider.name'),
      ...goodDelegates.slice(1),
      handoff('presentedSessionFingerprint(sessionId)'),
    ]).some((p) => p.includes('does not call') && p.includes(DELEGATES[0].producer))
  )
  check(
    'and it fails EVEN THOUGH rule 1 keeps admitting it, which is why both rules exist',
    checkFingerprintsAreProduced([
      delegate(DELEGATES[0], 'return this.deps.provider.name'),
      handoff('this.deps.ingestion.providerFingerprint'),
    ]).length === 0
  )
  check(
    'ANTI-INERT: a DELEGATES row whose file is absent fails rather than being a free pass',
    auditRateLimitFingerprints([
      mint(),
      callers,
      ...goodDelegates.slice(1),
      handoff('presentedSessionFingerprint(sessionId)'),
    ]).some((p) => p.includes('held by nothing'))
  )
  check(
    'a DELEGATES row whose getter is gone fails',
    auditRateLimitFingerprints([
      mint(),
      callers,
      { path: DELEGATES[0].file, source: 'class X {}\n' },
      ...goodDelegates.slice(1),
      handoff('presentedSessionFingerprint(sessionId)'),
    ]).some((p) => p.includes('does not declare'))
  )
  check(
    'the body is read to its OWN brace, so a producer call elsewhere in the module is not it',
    auditRateLimitFingerprints([
      mint(),
      callers,
      {
        path: DELEGATES[0].file,
        source:
          `class X {\n  get ${DELEGATES[0].member}(): F {\n    return this.deps.provider.name\n  }\n` +
          `  other() {\n    return ${DELEGATES[0].producer}(this.deps.provider)\n  }\n}\n`,
      },
      ...goodDelegates.slice(1),
      handoff('presentedSessionFingerprint(sessionId)'),
    ]).some((p) => p.includes('does not call'))
  )
  check(
    'the producers table records TRUST, and exactly one member is untrusted',
    PRODUCERS.filter((row) => row.trusted === false).length === 1
  )
  check(
    'and that one declares what it is confined to',
    PRODUCERS.find((row) => row.trusted === false).confinedTo === 'companion_handoff'
  )

  console.log(`check-ai-rate-limit-fingerprints self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
