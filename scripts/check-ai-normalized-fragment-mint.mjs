#!/usr/bin/env node
// check-ai-normalized-fragment-mint: a host-supplied disposition is adopted once, and the site
// that uses one as a KEY cannot be reached with a word nobody checked.
//
// D2-I5 (C3): "A provider-supplied disposition is checked for membership before it is used as a
// key, and the exhaustive map that decides what it means is kept."
//
// ## THE DEFECT WAS A TRUSTED ANNOTATION
//
// `StreamFragment.stopReason` is typed `AiStopDisposition` and a HOST provider fills it in: a
// contract implementation this package never sees can put any string there, and the compiler
// believes the declaration. The spine then indexed `ABORT_REASON_BY_STOP`, an object literal, with
// whatever arrived. A word outside the union answered `undefined`, so the frame read as a CLEAN
// END and the chat controller wrote `outcome: 'completed', reason: null` for a request the model
// had refused; `'constructor'` answered with a function. Ten lines from that index,
// `classifyStopReason` already takes the hostile-key posture with a `Map`, on wire text from the
// same providers, for exactly this reason.
//
// ## WHAT THE COMPILER DOES
//
// `#onStopFragment` takes a `NormalizedFragment`, and a raw `StreamFragment` is not assignable to
// it, so the one method that uses a disposition as a key is unreachable without the adoption
// having run. `ABORT_REASON_BY_STOP` stays an exhaustive `Record<AiStopDisposition, ...>`, so what
// a disposition MEANS is still a compile-forced decision. Neither needs a scan.
//
// ## WHAT IT DOES NOT, which is this file
//
//   1. A CAST. `as NormalizedFragment` compiles anywhere, and a forged adoption puts the trusted
//      annotation straight back. Rule 1, with the brand symbol beside it.
//   2. WHETHER THE ADOPTION STILL CHECKS. A mint that stopped calling `isStopDisposition` still
//      satisfies every type and every call site, and the behavioural cases would be the only
//      thing to notice. Rule 2.
//   3. WHETHER THE PUMP ADOPTS AT ALL. `#pump` could iterate `raw` and pass it to the pipeline
//      directly, which typechecks everywhere except the one stop-frame call. Rule 3.
//
// WHAT THIS CANNOT DO. It reads text over one module, so a provider whose fragments reach a second
// spine would be outside it, and there is no second spine. And it says nothing about whether
// `sanitizeStopReason` strips the right characters, which is `stop_reason.ts`'s own business and is
// held by a behavioural case asserting the metadata value against `[a-z0-9_-]`.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the brand, the adoption and the pump. */
export const SPINE = 'packages/ai/src/stream/stream_extension.ts'

export const BRAND = 'NORMALIZED'
export const TYPE = 'NormalizedFragment'
export const MINT = 'adoptFragment'
export const PREDICATE = 'isStopDisposition'

/** Blank comments and string literals, so neither carries a finding nor hides one. */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => `'${' '.repeat(Math.max(0, hit.length - 2))}'`)
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => `"${' '.repeat(Math.max(0, hit.length - 2))}"`)
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => '`' + ' '.repeat(Math.max(0, hit.length - 2)) + '`')
}

/** One member's body, by member openers rather than by balancing braces. */
export function memberBody(source, name) {
  const open = new RegExp(`^ {2}(?:async )?${name}\\(`, 'm').exec(source)
  if (open === null) return null
  const rest = source.slice(open.index + open[0].length)
  const next = /^ {2}(?:async )?[#A-Za-z_][\w]*\s*\(/m.exec(rest)
  return next === null ? rest : rest.slice(0, next.index)
}

/** Rule 1: the brand and the cast live in the spine, and the spine casts exactly once. */
export function checkTheAdoptionIsSole(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE)
  if (spine === undefined) {
    problems.push(
      `${SPINE} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing. It owns the brand, the adoption and the pump.'
    )
    return problems
  }
  for (const file of files) {
    const bare = stripCommentsAndStrings(file.source)
    const casts = [...bare.matchAll(new RegExp(`as ${TYPE}\\b`, 'g'))]
    if (file.path === SPINE) {
      if (casts.length !== 1) {
        problems.push(
          `${SPINE}: ${casts.length} cast(s) to \`${TYPE}\` and there must be exactly ONE, the ` +
            `mint inside \`${MINT}\`. Zero means nothing is adopted and the brand is a label; ` +
            'two means there is a second route to an adopted fragment, which puts the trusted ' +
            'annotation straight back.'
        )
      }
      continue
    }
    if (casts.length > 0) {
      problems.push(
        `${file.path}: casts to \`${TYPE}\`. A forged adoption is a host-supplied word used as a ` +
          'key with nothing checked, which is the defect: a word outside the union read as a ' +
          "CLEAN END and `'constructor'` answered with a function."
      )
    }
    if (new RegExp(`\\b${BRAND}\\b`).test(bare)) {
      problems.push(
        `${file.path}: names the brand symbol \`${BRAND}\`, declared non-exported in ${SPINE} ` +
          'precisely so the shape cannot be written by hand.'
      )
    }
  }
  return problems
}

/** Rule 2: the adoption still checks the three host-supplied fields. */
export function checkTheAdoptionStillChecks(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE)
  if (spine === undefined) return problems
  const bare = stripCommentsAndStrings(spine.source)

  const mint = new RegExp(`function ${MINT}\\(raw: StreamFragment\\): ${TYPE} \\{([\\s\\S]*?)\\n\\}`).exec(
    bare
  )
  if (mint === null) {
    problems.push(
      `${SPINE}: no \`function ${MINT}(raw: StreamFragment): ${TYPE} {\`. It is the sole ` +
        'constructor; if it moved, move this guard with it rather than leaving the rule green ' +
        'over nothing.'
    )
    return problems
  }
  const body = mint[1] ?? ''
  for (const [needle, why] of [
    [
      `${PREDICATE}(`,
      'the membership check. Without it the disposition is whatever a host wrote, which is the ' +
        'defect verbatim: the annotation is a claim the compiler believes and nothing verifies',
    ],
    [
      'sanitizeStopReason(',
      "the stop frame's own word, bounded and stripped before it can reach guard metadata. It " +
        'had no production caller outside the module declaring it: the two shipped parsers ' +
        'bound their word and every host contract implementation did not',
    ],
    [
      'sanitizeModelVersion(',
      'the reported model, against the varchar the audit column is. Same sentence as the line ' +
        'above and the same reason it belongs at adoption rather than once per adapter',
    ],
  ]) {
    if (!body.includes(needle)) {
      problems.push(
        `${SPINE}: \`${MINT}\` does not call \`${needle}\`. It must apply ${why}. A mint that ` +
          'stopped checking satisfies every type and every call site, and the behavioural cases ' +
          'would be the only thing left to notice.'
      )
    }
  }
  return problems
}

/** Rule 3: the pump adopts before anything reads the fragment. */
export function checkThePumpAdopts(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE)
  if (spine === undefined) return problems
  const bare = stripCommentsAndStrings(spine.source)
  const pump = memberBody(bare, '#pump')
  if (pump === null) {
    problems.push(`${SPINE}: no \`async #pump(\` member, so rule 3 would pass over nothing.`)
    return problems
  }
  const adoptions = [...pump.matchAll(new RegExp(`${MINT}\\(`, 'g'))]
  if (adoptions.length !== 1) {
    problems.push(
      `${SPINE}: \`#pump\` calls \`${MINT}(\` ${adoptions.length} time(s) and must call it ` +
        'exactly once, at the top of the loop. Zero means the pump iterates the provider’s own ' +
        'object, which typechecks everywhere except the stop-frame call; more than one means two ' +
        'adoptions of one fragment, and the second would re-strip an already-stripped word.'
    )
  }
  if (!/for await \(const raw of produce\(signal\)\)/.test(pump)) {
    problems.push(
      `${SPINE}: \`#pump\` does not iterate \`raw\`. The binding is named for what it is so the ` +
        'adopted value is the one in scope below it: a loop that calls the raw fragment ' +
        '`fragment` invites the next reader to use it, and the brand only refuses the one call ' +
        'site that happens to take the branded type.'
    )
  }
  return problems
}

/** All three rules over one corpus. */
export function auditNormalizedFragmentMint(files) {
  return [
    ...checkTheAdoptionIsSole(files),
    ...checkTheAdoptionStillChecks(files),
    ...checkThePumpAdopts(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src and tests (D2-I5)',
    dirs: ['packages/ai/src', 'packages/ai/tests'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditNormalizedFragmentMint(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-normalized-fragment-mint: ${problems.length} D2-I5 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-normalized-fragment-mint: OK (${files.length} AI file(s); one \`${MINT}\`, which ` +
      'checks all three host-supplied fields, and the pump adopts before anything reads).'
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

  const MINT_BODY =
    `function ${MINT}(raw: StreamFragment): ${TYPE} {\n` +
    `  const stopReason = ${PREDICATE}(raw.stopReason) ? raw.stopReason : undefined\n` +
    '  const isStop = raw.event === STOP_EVENT\n' +
    '  return {\n    ...raw,\n' +
    "    ...(isStop ? { data: sanitizeStopReason(raw.data) } : {}),\n" +
    '    ...(raw.modelVersion === undefined\n      ? {}\n' +
    "      : { modelVersion: sanitizeModelVersion(raw.modelVersion) ?? '' }),\n" +
    `  } as ${TYPE}\n}\n`
  const PUMP_BODY =
    '    for await (const raw of produce(signal)) {\n' +
    `      const fragment = ${MINT}(raw)\n` +
    '      if (fragment.event === STOP_EVENT) continue\n    }\n'
  const spine = (overrides = {}) => [
    {
      path: SPINE,
      source:
        `declare const ${BRAND}: unique symbol\n` +
        `export type ${TYPE} = StreamFragment & { readonly [${BRAND}]: 'adopted' }\n` +
        (overrides.mint ?? MINT_BODY) +
        'class S {\n' +
        '  async #pump(run: StreamRun): Promise<void> {\n' +
        (overrides.pump ?? PUMP_BODY) +
        '  }\n\n  async #other(): Promise<void> {}\n}\n',
    },
    {
      path: 'packages/ai/src/chat/ai_chat_controller.ts',
      source: overrides.caller ?? 'const x = 1\n',
    },
  ]

  check('the clean corpus passes', auditNormalizedFragmentMint(spine()).length === 0)

  check(
    '1 A CAST OUTSIDE THE SPINE FAILS, which puts the trusted annotation back',
    checkTheAdoptionIsSole(spine({ caller: `const f = raw as ${TYPE}\n` })).some((p) =>
      p.includes('CLEAN END')
    )
  )
  check(
    '1 the brand symbol named elsewhere fails',
    checkTheAdoptionIsSole(spine({ caller: `type Mine = { [${BRAND}]: 'adopted' }\n` })).some((p) =>
      p.includes('names the brand symbol')
    )
  )
  check(
    '1 A SECOND CAST INSIDE THE SPINE FAILS',
    checkTheAdoptionIsSole(spine({ mint: `${MINT_BODY}const spare = raw as ${TYPE}\n` })).some((p) =>
      p.includes('2 cast(s)')
    )
  )
  check(
    '1 a cast inside a STRING is not a cast, which the mutant corpus writes',
    checkTheAdoptionIsSole(spine({ caller: `const row = { replacement: 'raw as ${TYPE}' }\n` }))
      .length === 0
  )
  check(
    '1 the spine missing from the set fails',
    auditNormalizedFragmentMint([
      { path: 'packages/ai/src/chat/ai_chat_controller.ts', source: 'const x = 1\n' },
    ]).some((p) => p.includes('examined nothing'))
  )

  check(
    '2 A MINT THAT STOPPED CHECKING MEMBERSHIP FAILS, which every type would pass',
    checkTheAdoptionStillChecks(
      spine({ mint: MINT_BODY.replace(`${PREDICATE}(raw.stopReason) ? raw.stopReason : undefined`, 'raw.stopReason') })
    ).some((p) => p.includes(`does not call \`${PREDICATE}(\``))
  )
  check(
    '2 a mint that stopped stripping the stop word fails',
    checkTheAdoptionStillChecks(
      spine({ mint: MINT_BODY.replace('sanitizeStopReason(raw.data)', 'raw.data') })
    ).some((p) => p.includes('does not call `sanitizeStopReason(`'))
  )
  check(
    '2 a mint that stopped bounding the model version fails',
    checkTheAdoptionStillChecks(
      spine({ mint: MINT_BODY.replace('sanitizeModelVersion(raw.modelVersion) ?? \'\'', 'raw.modelVersion') })
    ).some((p) => p.includes('does not call `sanitizeModelVersion(`'))
  )
  check(
    '2 the mint missing entirely fails rather than passing over nothing',
    checkTheAdoptionStillChecks(spine({ mint: 'const nothing = 1\n' })).some((p) =>
      p.includes(`no \`function ${MINT}(`)
    )
  )

  check(
    '3 A PUMP THAT NEVER ADOPTS FAILS, which typechecks everywhere but one call',
    checkThePumpAdopts(
      spine({ pump: '    for await (const raw of produce(signal)) {\n      void raw\n    }\n' })
    ).some((p) => p.includes('0 time(s)'))
  )
  check(
    '3 adopting twice fails, because the second re-strips an already-stripped word',
    checkThePumpAdopts(
      spine({ pump: `${PUMP_BODY}    const again = ${MINT}(raw)\n` })
    ).some((p) => p.includes('2 time(s)'))
  )
  check(
    '3 a loop that binds the raw fragment as `fragment` fails',
    checkThePumpAdopts(
      spine({
        pump:
          '    for await (const fragment of produce(signal)) {\n' +
          `      const adopted = ${MINT}(fragment)\n      void adopted\n    }\n`,
      })
    ).some((p) => p.includes('does not iterate `raw`'))
  )
  check(
    '3 the pump missing entirely fails',
    checkThePumpAdopts([
      { path: SPINE, source: `class S {\n  async #other(): Promise<void> {}\n}\n` },
    ]).some((p) => p.includes('no `async #pump('))
  )

  console.log(`check-ai-normalized-fragment-mint self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
