#!/usr/bin/env node
/**
 * BGD-02's guard: the permanence axis has ONE vocabulary in this package.
 *
 * ## WHY A GUARD AND NOT A TYPE
 *
 * Because the thing to prevent is a SECOND DECLARATION, and no type can refuse one. BGD-02's
 * statement says the permanence vocabulary is "declared in `12-contracts.md`'s CTR-07 module and
 * imported from there, so this document owns the retry decision and not a second copy of the axis",
 * and `12-contracts.md`'s CTR-07 asks for `ERROR_PERMANENCE` as "a second `as const` array in the
 * same module" as `SOL_ERROR_CODES`, whose import graph must stay empty.
 *
 * Those two requirements cannot both be met by a new array. `REFUSAL_PERMANENCE` already exists in
 * `types/lifecycle.ts`, is published from `/types`, and is the key of two total `Record`s: the HTTP
 * refusal's and `JOB_REFUSAL`, the worker retry decision BGD-02 names as the permanence column's
 * reader. Declaring `ERROR_PERMANENCE` beside it would create exactly the second copy BGD-02
 * forbids, and `error_codes.ts` cannot import the existing one without giving up the empty graph.
 *
 * **The tree resolves it by having no per-code permanence at all, and that is a measurement rather
 * than a convenience.** A lifecycle refusal's permanence comes from the TENANT'S STATE, assigned six
 * times in `tenant_lifecycle_disposition.ts` with all six carrying one code, so a per-code table
 * would collapse `provisioning` (retryable, a race that resolves itself) into `suspended`
 * (permanent, a host configuration problem). CTR-07's own fallback, "ship the array alone", is
 * therefore the permanent outcome, and this gate is what keeps it one array.
 *
 * ## THE RULES
 *
 *   1. Exactly ONE `as const` array over the permanence members exists in `packages/sol/src`, and
 *      it is `REFUSAL_PERMANENCE` in the expected module. A second array with these members, under
 *      any name, is a violation wherever it is.
 *   2. `ERROR_PERMANENCE` is declared NOWHERE. It is named in prose by two documents and by
 *      `error_codes.ts`'s own docblock, which is why the rule reads declarations and not mentions.
 *   3. No `SOL_ERROR_META` table exists, because a per-code permanence is the construct measurement
 *      refuted. If a later wave lands one deliberately, this rule is the place that says so out
 *      loud rather than the place to delete quietly.
 *   4. Every total `Record` over the axis keys on `RefusalPermanence`, held against
 *      `TRANSPORT_FLOOR` in BOTH directions, so a transport that stops reading the axis is red and
 *      a new one has to raise the floor in the same diff. A bare "at least the two the design
 *      names" was the first version of this rule and it was already inert: the tree has three, so
 *      deleting one left two and the rule passed over the loss it exists to see.
 *   5. Anti-inert: the vocabulary was found at all, with its two members.
 *
 * WHAT IT CANNOT DO. It reads declarations textually, so a vocabulary assembled at runtime, or
 * spelled with different members that mean the same thing, is invisible. It also cannot judge
 * whether a `Record` over the axis is TOTAL, which is the compiler's job and is why rule 4 only
 * counts the keying.
 *
 * Run:        node scripts/check-one-permanence-vocabulary.mjs
 * Self-test:  node scripts/check-one-permanence-vocabulary.mjs --self-test
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'packages', 'sol', 'src')
export const HOME = 'types/lifecycle.ts'
export const MEMBERS = ['permanent', 'retryable']

/**
 * How many total `Record`s key on the axis, held in BOTH directions.
 *
 * Three, one per transport: `HTTP_REFUSAL`, `JOB_REFUSAL` and `COMMAND_REFUSAL`. It is a count and
 * not a list because the rule is about the axis keeping its readers, not about where they live, and
 * a bare floor was the first version's mistake: it was set to the two the design NAMES while the
 * tree had three, so deleting one left two and the rule passed. A transport that stops reading the
 * axis is how a permanence column quietly loses the reader that validates it, which is the R4 shape
 * `error_codes.ts` cites when it declines to ship one. Both directions, so a fourth transport
 * raises this number in the same diff rather than arriving unnoticed.
 */
export const TRANSPORT_FLOOR = 3

/** Comments blanked, strings kept: the subjects are declarations and string members. */
export function stripComments(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      out += text.slice(i, stop).replace(/[^\n]/g, ' ')
      i = stop
      continue
    }
    if (text.startsWith('//', i)) {
      let end = text.indexOf('\n', i)
      if (end === -1) end = text.length
      out += ' '.repeat(end - i)
      i = end
      continue
    }
    out += text[i]
    i += 1
  }
  return out
}

/** Every `.ts` file under `packages/sol/src`, as paths relative to it. */
function sources(at = SRC, prefix = '') {
  const out = []
  for (const name of readdirSync(at)) {
    const full = join(at, name)
    if (statSync(full).isDirectory()) {
      out.push(...sources(full, prefix ? `${prefix}/${name}` : name))
      continue
    }
    if (name.endsWith('.ts')) out.push(prefix ? `${prefix}/${name}` : name)
  }
  return out
}

/**
 * Judge a corpus of `{ relativePath: source }`.
 *
 * Taking the corpus as data rather than reading the disk is what lets the self-test plant a second
 * declaration in a file that does not exist, which is the violation this gate is for.
 */
export function validate(corpus) {
  const v = []
  const arrays = []
  let errorPermanence = []
  let errorMeta = []
  const recordKeys = []

  for (const [rel, raw] of Object.entries(corpus)) {
    const text = stripComments(raw)

    // Rule 1: an `as const` array whose members are exactly the axis, under any name.
    for (const m of text.matchAll(/export const ([A-Z_0-9]+) = \[([^\]]*)\] as const/g)) {
      const members = [...m[2].matchAll(/'([a-z-]+)'/g)].map((x) => x[1])
      if (members.length !== MEMBERS.length) continue
      if (MEMBERS.every((member) => members.includes(member))) {
        arrays.push({ rel, name: m[1] })
      }
    }

    // Rule 2 and rule 3: the two constructs measurement refuted.
    if (/export (const|type) ERROR_PERMANENCE\b/.test(text)) errorPermanence.push(rel)
    if (/export const SOL_ERROR_META\b/.test(text)) errorMeta.push(rel)

    // Rule 4: a total Record over the axis keys on the one type.
    for (const m of text.matchAll(/Record<\s*([A-Za-z]+)\s*,/g)) {
      if (m[1] === 'RefusalPermanence') recordKeys.push(rel)
    }
  }

  // Rule 5: anti-inert.
  if (arrays.length === 0) {
    v.push(
      'no permanence array was found anywhere in packages/sol/src, so every rule here examined nothing: the vocabulary was probably renamed or its members changed'
    )
  }

  // Rule 1.
  if (arrays.length > 1) {
    const where = arrays.map((a) => `${a.name} in ${a.rel}`).join(' and ')
    v.push(
      `the permanence axis has ${arrays.length} declarations (${where}), and BGD-02's statement forbids a second copy of it in those words: one of them has to import the other`
    )
  }
  const home = arrays.find((a) => a.rel === HOME)
  if (arrays.length > 0 && !home) {
    v.push(
      `the permanence array is not in ${HOME}, where /types publishes it from: moving it is an ABI change to a published vocabulary and needs to be a decision rather than a drift`
    )
  }
  if (home && home.name !== 'REFUSAL_PERMANENCE') {
    v.push(
      `the permanence array in ${HOME} is named ${home.name} and the published name is REFUSAL_PERMANENCE`
    )
  }

  // Rule 2.
  if (errorPermanence.length > 0) {
    v.push(
      `ERROR_PERMANENCE is declared in ${errorPermanence.join(', ')}. It is the second copy of the axis that BGD-02's own statement forbids, and REFUSAL_PERMANENCE already carries the two members with two total Records reading it`
    )
  }

  // Rule 3.
  if (errorMeta.length > 0) {
    v.push(
      `SOL_ERROR_META is declared in ${errorMeta.join(', ')}. A per-code permanence was REFUTED by measurement on 2026-12-05: tenant_lifecycle_disposition.ts assigns permanence from the tenant's state six times with all six carrying one code, so a per-code table collapses provisioning into suspended. If a later wave wants one deliberately, say so here rather than deleting this rule`
    )
  }

  // Rule 4, in both directions against the declared floor.
  if (arrays.length > 0 && recordKeys.length < TRANSPORT_FLOOR) {
    v.push(
      `only ${recordKeys.length} total Record(s) key on RefusalPermanence against a floor of ${TRANSPORT_FLOOR}, one per transport: a transport that stopped reading the axis is how the permanence column loses the reader that validates it`
    )
  }
  if (recordKeys.length > TRANSPORT_FLOOR) {
    v.push(
      `${recordKeys.length} total Record(s) key on RefusalPermanence against a floor of ${TRANSPORT_FLOOR}: a new transport is welcome and has to raise TRANSPORT_FLOOR in the same diff, which is what makes the floor a ratchet rather than a guess`
    )
  }

  return { violations: v, arrays: arrays.length, records: recordKeys.length }
}

function readCorpus() {
  const corpus = {}
  for (const rel of sources()) {
    corpus[rel] = readFileSync(join(SRC, rel)).toString('utf8')
  }
  return corpus
}

function selfTest() {
  const base = readCorpus()
  let cases = 0
  let bad = 0
  const say = (name, ok, detail = '') => {
    cases += 1
    if (!ok) bad += 1
    console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail ? '  ' + detail : ''}`)
  }
  const run = (patch) => validate({ ...base, ...patch })

  const clean = run({})
  say('the real tree is clean', clean.violations.length === 0, JSON.stringify(clean.violations))
  say('the real tree has exactly one array', clean.arrays === 1, String(clean.arrays))
  say(
    'and exactly the declared floor of Records, one per transport',
    clean.records === TRANSPORT_FLOOR,
    String(clean.records)
  )

  // Rule 1: the second copy, which is the whole subject.
  say(
    'a SECOND permanence array under another name is red, wherever it is',
    run({
      'exceptions/error_codes.ts':
        base['exceptions/error_codes.ts'] +
        "\nexport const JOB_PERMANENCE = ['permanent', 'retryable'] as const\n",
    }).violations.some((x) => x.includes('has 2 declarations'))
  )
  say(
    'a second copy in a file that does not exist yet is red too',
    run({
      'jobs/unpublished/permanence.ts':
        "export const WORK_PERMANENCE = ['permanent', 'retryable'] as const\n",
    }).violations.some((x) => x.includes('has 2 declarations'))
  )
  say(
    'an array with the same members in a DIFFERENT order is still the same axis',
    run({
      'jobs/unpublished/permanence.ts':
        "export const WORK_PERMANENCE = ['retryable', 'permanent'] as const\n",
    }).violations.some((x) => x.includes('has 2 declarations'))
  )
  say(
    'an unrelated two-member array is NOT the axis, which is the null arm of rule 1',
    run({
      'jobs/unpublished/other.ts': "export const SIDES = ['left', 'right'] as const\n",
    }).violations.length === 0
  )

  // Rule 2.
  say(
    "ERROR_PERMANENCE declared anywhere is red, which is CTR-07's construct the tree refutes",
    run({
      'exceptions/error_codes.ts':
        base['exceptions/error_codes.ts'] +
        "\nexport const ERROR_PERMANENCE = ['permanent', 'retryable'] as const\n",
    }).violations.some((x) => x.includes('ERROR_PERMANENCE is declared'))
  )
  say(
    'ERROR_PERMANENCE named only in PROSE is not a declaration, which the real tree relies on',
    run({}).violations.length === 0
  )

  // Rule 3.
  say(
    'SOL_ERROR_META is red, with the measurement in the message',
    run({
      'exceptions/error_codes.ts':
        base['exceptions/error_codes.ts'] + '\nexport const SOL_ERROR_META = {}\n',
    }).violations.some((x) => x.includes('collapses provisioning into suspended'))
  )

  // Rule 4.
  say(
    'a transport that stops keying on RefusalPermanence is red',
    run({
      'jobs/unpublished/job_refusal.ts': base['jobs/unpublished/job_refusal.ts'].replace(
        'Record<RefusalPermanence, JobRefusalOutcome>',
        () => 'Record<string, JobRefusalOutcome>'
      ),
    }).violations.some((x) => x.includes('against a floor of'))
  )
  say(
    'a FOURTH transport is red until the floor is raised, which is the other direction',
    run({
      'jobs/unpublished/another_transport.ts':
        'export const WEBHOOK_REFUSAL: Record<RefusalPermanence, number> = { permanent: 1 }',
    }).violations.some((x) => x.includes('raise TRANSPORT_FLOOR'))
  )

  // Rule 5.
  say(
    'a renamed or re-membered vocabulary is red rather than vacuously clean',
    run({
      'types/lifecycle.ts': base['types/lifecycle.ts'].replace(
        "export const REFUSAL_PERMANENCE = ['permanent', 'retryable'] as const",
        () => "export const REFUSAL_PERMANENCE = ['permanent', 'retryable', 'unknown'] as const"
      ),
    }).violations.some((x) => x.includes('examined nothing'))
  )

  // The stripper.
  say(
    'a second array inside a block comment is not a declaration',
    run({
      'jobs/unpublished/other.ts':
        "/* export const X = ['permanent', 'retryable'] as const */\nexport const Y = 1\n",
    }).violations.length === 0
  )

  console.log(`check-one-permanence-vocabulary --self-test: ${cases} case(s), ${bad} failure(s)`)
  return bad === 0 ? 0 : 1
}

function main() {
  if (process.argv.includes('--self-test')) return selfTest()
  const out = validate(readCorpus())
  console.log(
    `check-one-permanence-vocabulary: ${out.arrays} permanence array(s), ${out.records} Record(s) keyed on RefusalPermanence`
  )
  for (const line of out.violations) console.error(`VIOLACION  ${line}`)
  if (out.violations.length === 0) {
    console.log(
      'check-one-permanence-vocabulary: one vocabulary, in its published home, with no per-code table beside it'
    )
  }
  return out.violations.length === 0 ? 0 : 1
}

if (import.meta.main) process.exit(main())
