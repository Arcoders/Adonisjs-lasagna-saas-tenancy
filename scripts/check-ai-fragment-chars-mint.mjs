#!/usr/bin/env node
// check-ai-fragment-chars-mint: an answer size is minted once, and the two tables that decide what
// an answer IS are total by annotation rather than by accident.
//
// D2-I1 (C1): "A fragment's answer-payload size is a minted value, and no bound may be computed any
// other way."
//
// ## WHAT THE COMPILER DOES, so this file does not claim it
//
// `FRAGMENT_CARRIERS: Record<keyof StreamFragment, CarrierRule>` is total over the interface's
// fields, so an eighth field added the way `toolCall` was added does not compile until somebody
// classifies it. `ANSWER_PAYLOAD_BY_EVENT: Record<AiReservedSseEvent, ...>` is total over the
// reserved vocabulary for the same reason. Those two are the invariant's real force and they are
// the compiler's, not this scan's.
//
// ## WHAT IT DOES NOT, which is this file's whole subject
//
//   1. A CAST. `as FragmentChars` compiles anywhere, because `as` asks only for sufficient overlap
//      and a brand on a primitive gives it. That is the same hole `AdmittedPayload`,
//      `StreamTimeoutMs` and `SeamProblem` have, and a claim of the opposite about a private field
//      was refuted by a plant in D12. Rule 1.
//   2. THE ANNOTATION ITSELF. Delete `: Record<keyof StreamFragment, CarrierRule>` and the object
//      literal still compiles, still has seven keys, and is now total over NOTHING: the next field
//      added is simply absent from it and every reader silently stops asking. The totality is
//      bought by the annotation and the annotation is bought by nobody, which is the shape
//      `ATTRIBUTION_BY_SOURCE` needed the same rule for in C8. Rule 2.
//   3. A HOSTILE KEY. `StreamFragment.event` is a `string` a host provider controls, so
//      `ANSWER_PAYLOAD_BY_EVENT[fragment.event]` answers for `constructor` and for `__proto__`.
//      This is the exact defect the sibling invariant D2-I5 repairs one file away, where the spine
//      indexed `ABORT_REASON_BY_STOP` with a host-supplied word while a hostile-key-safe `Map`
//      sat ten lines from it. Rule 3.
//
// THE `.data.length` BAN IS DELIBERATELY NOT SHIPPED and the analysis says so in its ledger row 1.
// `data.length` is a legitimate expression on any non-answer path, the spine reads it for the
// preamble bound, and a text rule over it would need an exemption list, which is a door. What makes
// the pattern inexpressible where it matters is the TYPE: a bound whose parameter is `FragmentChars`
// cannot be fed a length, whatever it is spelled.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module allowed to produce a `FragmentChars` and to index the event table. */
export const MINT_MODULE = 'packages/ai/src/config/fragment_chars.ts'

/** Where the reserved frame vocabulary is declared. */
export const VOCABULARY = 'packages/ai/src/config/constants.ts'

export const BRAND = 'FRAGMENT_CHARS'
export const TYPE = 'FragmentChars'
export const MINT = 'fragmentPayloadChars'
export const CARRIERS = 'FRAGMENT_CARRIERS'
export const BY_EVENT = 'ANSWER_PAYLOAD_BY_EVENT'

/**
 * Blank comments and string literals, so neither carries a finding nor hides one.
 *
 * CRLF is normalised FIRST, and that is not tidying: rule 2 matches a multi-line
 * annotation, and this repository's working tree is CRLF, so the first version of this
 * file reported the real table as unannotated. A guard red for the wrong reason is a
 * guard nobody can read, and it is the same measurement for a different cause as a
 * guard GREEN for the wrong reason.
 */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => `'${' '.repeat(Math.max(0, hit.length - 2))}'`)
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => `"${' '.repeat(Math.max(0, hit.length - 2))}"`)
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => '`' + ' '.repeat(Math.max(0, hit.length - 2)) + '`')
}

/** Rule 1: the brand, the cast and the raw table index belong to the minting module. */
export function checkTheMintIsTheOnlyProducer(files) {
  const problems = []
  for (const file of files) {
    if (file.path === MINT_MODULE) continue
    const bare = stripCommentsAndStrings(file.source)
    if (new RegExp(`as ${TYPE}\\b`).test(bare)) {
      problems.push(
        `${file.path}: casts to \`${TYPE}\`. A cast is the one route past the mint and the brand ` +
          'cannot refuse it, so a bound fed a forged size is back to measuring whichever field ' +
          `was in scope. Call \`${MINT}\` from ${MINT_MODULE}.`
      )
    }
    if (new RegExp(`\\b${BRAND}\\b`).test(bare)) {
      problems.push(
        `${file.path}: names the brand symbol \`${BRAND}\`, which is declared non-exported in ` +
          `${MINT_MODULE} precisely so the shape cannot be written by hand.`
      )
    }
    if (new RegExp(`<${TYPE}>`).test(bare)) {
      problems.push(`${file.path}: uses a \`<${TYPE}>\` assertion, which is the cast respelled.`)
    }
  }
  return problems
}

/** Rule 2: the mint is sole, and both tables carry the annotation that makes them total. */
export function checkTheTablesAreAnnotated(files) {
  const problems = []
  const mint = files.find((file) => file.path === MINT_MODULE)
  if (mint === undefined) {
    problems.push(
      `${MINT_MODULE} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing. It owns the brand, the mint and both decision tables.'
    )
    return problems
  }
  const bare = stripCommentsAndStrings(mint.source)

  if (!new RegExp(`export function ${MINT}\\([^)]*\\): ${TYPE} \\{`).test(bare)) {
    problems.push(
      `${MINT_MODULE}: no \`export function ${MINT}(...): ${TYPE} {\`. It is the sole producer; ` +
        'if it moved, move this guard with it rather than leaving the rule green over nothing.'
    )
    return problems
  }
  // A SECOND RULER, AND NOT A SECOND RETURN TYPE. The first version of this rule counted every
  // function declaring `: FragmentChars` and went red over `addFragmentChars`, the helper the rule
  // itself forced into existence. That is the mistake D4 measured in two guards from one side and
  // D13 from the other: a sum of two minted values is closed under the brand and cannot invent a
  // size from a field, so it is not a ruler. What IS a ruler is a function that takes a FRAGMENT
  // and answers a size, because that is where the decision about which carrier holds the answer
  // gets made, and making it twice is how thirteen findings came to be one decision spelled
  // differently at each reader.
  const rulers = [...bare.matchAll(new RegExp(`\\(\\s*\\w+: StreamFragment\\s*\\): ${TYPE}\\b`, 'g'))]
  if (rulers.length !== 1) {
    problems.push(
      `${MINT_MODULE}: ${rulers.length} function(s) measure a \`StreamFragment\` into a ` +
        `\`${TYPE}\`, and there must be exactly one. A second ruler is a second answer to "which ` +
        'carrier holds the answer", which is the question this whole rail exists to make once. ' +
        'Arithmetic over already-minted sizes is NOT a ruler and is deliberately not counted here.'
    )
  }

  for (const [table, annotation, why] of [
    [
      CARRIERS,
      `Record<keyof StreamFragment, CarrierRule>`,
      'keyed on `keyof StreamFragment`, so an eighth field added the way `toolCall` was added ' +
        'does not compile until somebody classifies it. Without the annotation the literal still ' +
        'compiles, still has its keys, and is total over NOTHING',
    ],
    [
      BY_EVENT,
      `Record<\n  AiReservedSseEvent,`,
      'keyed on the reserved frame vocabulary, so a reserved event added without a decision does ' +
        'not compile. Without the annotation a new event is simply absent and every reader ' +
        'silently stops asking',
    ],
  ]) {
    if (!bare.includes(`export const ${table}: ${annotation}`)) {
      problems.push(
        `${MINT_MODULE}: \`${table}\` is not declared \`${table}: ${annotation.replace(/\n\s*/g, ' ')}\`. ` +
          `It must be ${why}. THE COMPILER CANNOT ASK FOR ITS OWN ANNOTATION, which is this ` +
          "rule's only reason to exist."
      )
    }
  }
  return problems
}

/** Rule 3: a host-supplied frame name never indexes the table raw. */
export function checkTheEventLookupIsGuarded(files) {
  const problems = []
  for (const file of files) {
    const bare = stripCommentsAndStrings(file.source)
    const indexes = [...bare.matchAll(new RegExp(`${BY_EVENT}\\[`, 'g'))]
    if (indexes.length === 0) continue
    if (file.path !== MINT_MODULE) {
      problems.push(
        `${file.path}: indexes \`${BY_EVENT}\` directly. \`StreamFragment.event\` is a \`string\` ` +
          'a host provider controls, so a raw lookup answers for `constructor` and for ' +
          '`__proto__`. That is the defect the sibling invariant repairs one file away, where the ' +
          'spine indexed `ABORT_REASON_BY_STOP` with a host word while a hostile-key-safe `Map` ' +
          `sat ten lines from it. Read it through \`carriesAnswer\` or \`${MINT}\`.`
      )
      continue
    }
    if (!/export function isReservedSseEvent\(event: string\): event is AiReservedSseEvent \{/.test(bare)) {
      problems.push(
        `${MINT_MODULE}: no \`isReservedSseEvent\` type predicate. The table's own indexes are ` +
          'admitted only because every one of them sits behind a membership check; without the ' +
          'predicate this module is the hostile-key hole rather than the place that closes it.'
      )
    }
    if (!/const RESERVED = new Set<string>\(AI_RESERVED_SSE_EVENTS\)/.test(bare)) {
      problems.push(
        `${MINT_MODULE}: the membership check is not a \`Set\` built from the vocabulary. An ` +
          'object-literal lookup is what makes a hostile key answer at all, and the ' +
          'stop-reason classifier already took the `Set` posture for this exact reason.'
      )
    }
  }
  return problems
}

/** All three rules over one corpus. */
export function auditFragmentCharsMint(files) {
  return [
    ...checkTheMintIsTheOnlyProducer(files),
    ...checkTheTablesAreAnnotated(files),
    ...checkTheEventLookupIsGuarded(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src and tests (D2-I1)',
    dirs: ['packages/ai/src', 'packages/ai/tests'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditFragmentCharsMint(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-fragment-chars-mint: ${problems.length} D2-I1 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-fragment-chars-mint: OK (${files.length} AI file(s); \`${TYPE}\` is minted only by ` +
      `\`${MINT}\`, both decision tables carry their annotation, and no host frame name indexes ` +
      `\`${BY_EVENT}\` raw).`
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

  const mintSource =
    `declare const ${BRAND}: unique symbol\n` +
    `export type ${TYPE} = number & { readonly [${BRAND}]: 'chars' }\n` +
    `export const ${CARRIERS}: Record<keyof StreamFragment, CarrierRule> = {\n` +
    "  data: { kind: 'payload', measure: (f) => f.data },\n}\n" +
    `export const ${BY_EVENT}: Record<\n  AiReservedSseEvent,\n` +
    '  readonly (keyof StreamFragment)[]\n> = {\n' +
    "  token: ['data'],\n}\n" +
    'const RESERVED = new Set<string>(AI_RESERVED_SSE_EVENTS)\n' +
    'export function isReservedSseEvent(event: string): event is AiReservedSseEvent {\n' +
    '  return RESERVED.has(event)\n}\n' +
    `export function ${MINT}(fragment: StreamFragment): ${TYPE} {\n` +
    "  const event = fragment.event ?? 'token'\n" +
    `  if (!isReservedSseEvent(event)) return 0 as ${TYPE}\n` +
    `  return ${BY_EVENT}[event].length as ${TYPE}\n}\n`
  const corpus = (overrides = {}) => [
    { path: MINT_MODULE, source: overrides.mint ?? mintSource },
    {
      path: 'packages/ai/src/extraction/output_gate.ts',
      source: overrides.reader ?? `return exceedsAnswerBound(${MINT}(applyPayload(measured)))\n`,
    },
  ]

  check('the clean corpus passes', auditFragmentCharsMint(corpus()).length === 0)

  check(
    '1 A CAST OUTSIDE THE MINT FAILS, which is the one route the brand cannot refuse',
    checkTheMintIsTheOnlyProducer(
      corpus({ reader: `const chars = measured.payload.length as ${TYPE}\n` })
    ).some((p) => p.includes('forged size'))
  )
  check(
    '1 the brand symbol named elsewhere fails',
    checkTheMintIsTheOnlyProducer(
      corpus({ reader: `type Mine = number & { [${BRAND}]: 'chars' }\n` })
    ).some((p) => p.includes('names the brand symbol'))
  )
  check(
    '1 the angle-bracket assertion fails',
    checkTheMintIsTheOnlyProducer(corpus({ reader: `const c = <${TYPE}>raw\n` })).some((p) =>
      p.includes('assertion')
    )
  )
  check(
    '1 A CAST INSIDE A STRING IS NOT A CAST, which is what the mutant corpus writes',
    checkTheMintIsTheOnlyProducer(
      corpus({ reader: `const row = { replacement: 'total as ${TYPE}' }\n` })
    ).length === 0
  )
  check(
    '1 a cast in a COMMENT is not a cast',
    checkTheMintIsTheOnlyProducer(
      corpus({ reader: `// this used to read \`len as ${TYPE}\`\nconst c = ${MINT}(f)\n` })
    ).length === 0
  )

  check(
    '2 THE CARRIER TABLE WITHOUT ITS ANNOTATION FAILS, and the compiler cannot ask for it',
    checkTheTablesAreAnnotated(
      corpus({
        mint: mintSource.replace(
          `export const ${CARRIERS}: Record<keyof StreamFragment, CarrierRule> =`,
          `export const ${CARRIERS} =`
        ),
      })
    ).some((p) => p.includes(`\`${CARRIERS}\` is not declared`))
  )
  check(
    '2 the event table without its annotation fails',
    checkTheTablesAreAnnotated(
      corpus({
        mint: mintSource.replace(
          `export const ${BY_EVENT}: Record<\n  AiReservedSseEvent,\n  readonly (keyof StreamFragment)[]\n> =`,
          `export const ${BY_EVENT} =`
        ),
      })
    ).some((p) => p.includes(`\`${BY_EVENT}\` is not declared`))
  )
  check(
    '2 A SECOND RULER FAILS, which is a second function measuring a FRAGMENT',
    checkTheTablesAreAnnotated(
      corpus({
        mint:
          mintSource +
          `export function alsoChars(f: StreamFragment): ${TYPE} {\n  return 0 as ${TYPE}\n}\n`,
      })
    ).some((p) => p.includes('2 function(s) measure'))
  )
  check(
    '2 ARITHMETIC OVER MINTED SIZES IS NOT A RULER, which the first version of this rule refused',
    checkTheTablesAreAnnotated(
      corpus({
        mint:
          mintSource +
          `export function addFragmentChars(a: ${TYPE}, b: ${TYPE}): ${TYPE} {\n` +
          `  return (a + b) as ${TYPE}\n}\n`,
      })
    ).length === 0
  )
  check(
    '2 the mint missing entirely fails',
    checkTheTablesAreAnnotated(corpus({ mint: 'export const nothing = 1\n' })).some((p) =>
      p.includes(`no \`export function ${MINT}`)
    )
  )
  check(
    '2 the minting module missing from the set fails',
    auditFragmentCharsMint([
      { path: 'packages/ai/src/extraction/output_gate.ts', source: 'const x = 1\n' },
    ]).some((p) => p.includes('examined nothing'))
  )

  check(
    '3 A RAW TABLE INDEX OUTSIDE THE MINT FAILS, because `event` is a host string',
    checkTheEventLookupIsGuarded(
      corpus({ reader: `const fields = ${BY_EVENT}[fragment.event ?? 'token']\n` })
    ).some((p) => p.includes('answers for `constructor`'))
  )
  check(
    '3 the mint losing its membership predicate fails',
    checkTheEventLookupIsGuarded(
      corpus({
        mint: mintSource.replace(
          'export function isReservedSseEvent(event: string): event is AiReservedSseEvent {',
          'function reserved(event: string): boolean {'
        ),
      })
    ).some((p) => p.includes('no `isReservedSseEvent` type predicate'))
  )
  check(
    '3 the membership check demoted to an object lookup fails',
    checkTheEventLookupIsGuarded(
      corpus({
        mint: mintSource.replace(
          'const RESERVED = new Set<string>(AI_RESERVED_SSE_EVENTS)',
          'const RESERVED = { token: true }'
        ),
      })
    ).some((p) => p.includes('not a `Set` built from the vocabulary'))
  )
  check(
    '3 a module that never indexes the table is not judged by this rule',
    checkTheEventLookupIsGuarded(
      corpus({ reader: `const c = ${MINT}(fragment)\n` })
    ).length === 0
  )

  console.log(`check-ai-fragment-chars-mint self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
