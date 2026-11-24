#!/usr/bin/env node
// check-ai-reserve-choke: Q2's choke, and the rule Q9 owed.
//
// Q2 of `08-cost-quota.md` (D5-I2): "One MODULE mints every currency reservation in this package,
// and the reserve rail's precondition lives inside the mint."
// Q9's enforcement half (D5-I9): "`settleTokens` is the only token settle in `packages/ai/src`."
//
// WHY THERE IS A SCAN AT ALL, SINCE THE REST OF THIS RAIL IS TYPES. The package spent an entire
// structural scan, I10, proving who may RESOLVE a price, and had no rule about who may PLACE the
// hold. Three implementations of the estimate-to-reserve step followed, with the reserve rail's
// precondition restated in two of them and absent from the third, and that absence is a confirmed
// critical: the engine demands `Math.floor(worstCase) > 0` and refuses with an UNTYPED `Error`, so
// a host pricing a model at nothing had every async ingest to it answer `rate_limit_unavailable`, a
// retryable 503 for ever, naming the rate limiter while the cause sat in the price book. No type
// can say "there is no second place this could be missing from". A file rule can.
//
//   1. A RAIL `.reserve(` LIVES ONLY IN A DECLARED OWNER, and each owner declares which rail it
//      owns. One currency owner, three token owners, held in BOTH directions: an undeclared file
//      that reserves is red, and a declared owner that has stopped reserving is red too, because
//      an owner with no subject is a row that makes this rule look wider than it is.
//   2. THE CURRENCY OWNER RESERVES EXACTLY ONCE, INSIDE THE MINT. A count alone is not a locator,
//      which is the lesson `check-ai-invariant-18.mjs` paid for in D4: it counted `slice(0, MAX)`
//      sites without locating them, so a plant that kept the count at one left the gate green. So
//      the single call is also held inside `reserveCostPlan`'s own brace span.
//   3. A TOKEN OWNER'S RESERVE NAMES A TOKEN QUOTA. The third argument is not read; the SECOND is,
//      and it must be `AI_TOKENS_QUOTA` or the spine's narrowed `options.quota`, whose type Q2
//      reduced to that one name. Without this the file rule would admit a currency reserve written
//      inside a token owner, which is the one way the choke could be escaped without a new file.
//   4. NO CAST TO `PlacedCostReservation` OUTSIDE THE MINT MODULE. The brand's claim is that the
//      hold was placed through the mint, and a cast makes that claim without placing anything.
//   5. THE MINT IS REACHED. Zero callers of `reserveCostPlan(` outside its own module is a failure:
//      a choke nothing goes through forbids a shape nothing produces.
//   6. A METERING `.settle(` LIVES ONLY IN `cost/money.ts`, and this is the rule Q9 deferred to the
//      script Q2 creates. It is NARROWER than Q9 words it, which admits `money.ts` and
//      `cost_gate.ts`: written that way it would have been red the day it landed, on a site neither
//      Q2 nor Q9 names, since the streaming spine settled the currency hold from a third file. So
//      Q2 moved the currency settle into `money.ts` too and the rule is one file.
//
//      THE HARD PART OF RULE 6 IS NOT THE ALLOWLIST, IT IS THAT `.settle(` IS NOT ONE SUBJECT.
//      `AiActionLedger.settle` is a different method on a different rail, and two production sites
//      call it. A receiver-name pattern cannot tell them apart and would be evaded by a rename,
//      which is the correction the review made to Q7's dispatch rule one invariant along. So the
//      non-metering sites are DECLARED, by file and by receiver text, and held in both directions:
//      an undeclared `.settle(` is red, and a declared row whose site is gone is red too.
//
// WHAT THIS CANNOT DO, in those words. It cannot see a caller that obtained a rail some other way
// and reserved through it, which no source rule reaches. It cannot tell whether the amount passed
// to a token reserve is the right amount; that is Q3's subject, in wave 10, and its rule arrives
// here rather than in a second script. And rule 3 reads one argument on one line, so a quota name
// computed into a local is invisible to it: there is no such site today and a floor would not
// catch one, which is why rule 1 is the load-bearing half.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via git
// ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that mints every currency reservation, and the one file rule 4 exempts. */
export const CURRENCY_OWNER = 'packages/ai/src/cost/cost_gate.ts'

/** The mint itself, whose span rule 2 holds the single currency reserve inside. */
export const CURRENCY_MINT = 'reserveCostPlan'

/** The module that owns every settle against the metering rail. */
export const SETTLE_OWNER = 'packages/ai/src/cost/money.ts'

/**
 * Who may reserve, and against which rail. Held in both directions, so this table only shrinks
 * when a reserve site genuinely goes away.
 */
export const RESERVE_OWNERS = Object.freeze({
  [CURRENCY_OWNER]: 'currency',
  'packages/ai/src/retrieval/embedding_ingestion_service.ts': 'tokens',
  'packages/ai/src/retrieval/retrieval_service.ts': 'tokens',
  'packages/ai/src/stream/stream_extension.ts': 'tokens',
})

/** The quota expressions a token owner may reserve against. */
export const TOKEN_QUOTA_ARGUMENTS = Object.freeze(['AI_TOKENS_QUOTA', 'options.quota'])

/**
 * The `.settle(` calls in this package that are NOT the metering rail's, by file and by receiver.
 *
 * Both are `AiActionLedger.settle`, which closes a human-in-the-loop action's row. They are a
 * different method on a different rail and they are declared rather than pattern-matched, because a
 * receiver-name rule is evaded by a rename and this one is held in both directions instead.
 */
export const DECLARED_FOREIGN_SETTLES = Object.freeze([
  {
    path: 'packages/ai/src/extraction/ai_extract_controller.ts',
    receiver: 'ledger',
    why: "AiActionLedger.settle, releasing a confirmed action's row rather than metering anything.",
  },
  {
    path: 'packages/ai/src/tools/tool_executor.ts',
    receiver: 'this.deps.actionLedger?',
    why: 'AiActionLedger.settle, writing the handler result onto the claimed action row.',
  },
])

/** The mints rule 5 holds, each with the module that owns it. */
export const MINTS = Object.freeze([
  { call: 'reserveCostPlan(', owner: CURRENCY_OWNER },
  { call: 'settleTokens(', owner: SETTLE_OWNER },
  { call: 'settleCostMicros(', owner: SETTLE_OWNER },
])

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** Every line carrying `needle`, as `{ line, text }`, over comment-stripped source. */
function linesOf(source, needle) {
  const found = []
  stripComments(source)
    .split('\n')
    .forEach((text, index) => {
      if (text.includes(needle)) found.push({ line: index + 1, text })
    })
  return found
}

/**
 * The 1-indexed line range of a top-level function, by brace column.
 *
 * `null` when the declaration is absent. The close is the first line that is exactly `}` at column
 * zero, which is what prettier guarantees for a top-level declaration in this package and is the
 * same bound `check-ai-invariant-15.mjs` relies on. Crude, and it only has to be right about one
 * function in one file.
 */
export function spanOfFunction(source, name) {
  const lines = stripComments(source).split('\n')
  const open = lines.findIndex((text) => new RegExp(`function ${name}\\s*\\(`).test(text))
  if (open === -1) return null
  for (let at = open + 1; at < lines.length; at += 1) {
    if (lines[at] === '}') return { from: open + 1, to: at + 1 }
  }
  return { from: open + 1, to: lines.length }
}

/** Rules 1 to 3: who reserves, how often, and against what. */
export function checkReserveOwners(files) {
  const problems = []
  const sawReserve = new Set()

  for (const { path, source } of files) {
    const hits = linesOf(source, '.reserve(')
    const role = RESERVE_OWNERS[path]

    if (hits.length > 0 && role === undefined) {
      for (const hit of hits) {
        problems.push(
          `${path}:${hit.line}: a \`.reserve(\` outside every declared owner. Currency goes through ` +
            `\`${CURRENCY_MINT}\` in \`${CURRENCY_OWNER}\`, which carries the rail's precondition; a ` +
            'new token owner is a row in RESERVE_OWNERS with a reason somebody signs.'
        )
      }
      continue
    }
    if (role === undefined) continue
    if (hits.length === 0) continue
    sawReserve.add(path)

    if (role === 'currency') {
      if (hits.length !== 1) {
        problems.push(
          `${path}: ${hits.length} \`.reserve(\` call(s) and Q2 allows exactly one, the mint's own. ` +
            'A second one here is the three-implementations problem starting again inside the one ' +
            'file that is allowed to reserve.'
        )
      }
      const span = spanOfFunction(source, CURRENCY_MINT)
      if (span === null) {
        problems.push(
          `${path}: no \`function ${CURRENCY_MINT}(\`, so the currency mint is gone and rule 2 has ` +
            'nothing to hold its reserve inside.'
        )
      } else {
        for (const hit of hits) {
          if (hit.line < span.from || hit.line > span.to) {
            problems.push(
              `${path}:${hit.line}: a \`.reserve(\` outside \`${CURRENCY_MINT}\`'s body (lines ` +
                `${span.from} to ${span.to}). A count is not a locator: moving the call out of the ` +
                'mint and leaving one in the file keeps every count the same.'
            )
          }
        }
      }
      continue
    }

    for (const hit of hits) {
      const args = hit.text.slice(hit.text.indexOf('.reserve(') + '.reserve('.length)
      const named = TOKEN_QUOTA_ARGUMENTS.some((quota) => args.includes(quota))
      // A reserve whose arguments are reflowed onto later lines carries no quota on this line, and
      // that is the one shape this rule cannot read. It is reported rather than passed over,
      // because a silent skip is how an argument rule becomes decoration.
      const reflowed = args.trim().endsWith('(') || args.trim().length === 0
      if (!named && !reflowed) {
        problems.push(
          `${path}:${hit.line}: a token owner's \`.reserve(\` must name ${TOKEN_QUOTA_ARGUMENTS.join(
            ' or '
          )} as its quota, and this line names neither. A currency reserve written inside a token ` +
            'owner is the one way the choke is escaped without a new file.'
        )
      }
      if (reflowed) {
        problems.push(
          `${path}:${hit.line}: this \`.reserve(\` carries no argument on its own line, so rule 3 ` +
            'cannot read its quota. Put the quota on the call line.'
        )
      }
    }
  }

  for (const [path, role] of Object.entries(RESERVE_OWNERS)) {
    if (!sawReserve.has(path)) {
      problems.push(
        `${path}: declared the ${role} reserve owner and contains no \`.reserve(\`. Either the site ` +
          'moved, in which case this rule is watching the wrong file, or it is gone, in which case ' +
          'delete the row: an owner with no subject makes the rule look wider than it is.'
      )
    }
  }

  return problems
}

/** Rule 4: no cast to the placed-reservation brand outside the mint module. */
export function checkNoForeignCast(files) {
  const problems = []
  const pattern = /\bas\s+PlacedCostReservation\b|<\s*PlacedCostReservation\s*>/g
  for (const { path, source } of files) {
    if (path === CURRENCY_OWNER) continue
    const bare = stripComments(source)
    for (const hit of bare.matchAll(pattern)) {
      const line = bare.slice(0, hit.index).split('\n').length
      problems.push(
        `${path}:${line}: a cast to \`PlacedCostReservation\` outside \`${CURRENCY_OWNER}\`. The ` +
          "brand's claim is that the hold went through the mint, and a cast makes that claim " +
          'without placing anything.'
      )
    }
  }
  return problems
}

/** Rule 5: every mint is reached from outside the module that owns it. */
export function checkMintsAreReached(files) {
  const problems = []
  for (const { call, owner } of MINTS) {
    const declared = files.some(
      ({ path, source }) =>
        path === owner && new RegExp(`function ${call.slice(0, -1)}\\s*\\(`).test(stripComments(source))
    )
    if (!declared) {
      problems.push(
        `${owner}: no \`function ${call.slice(0, -1)}(\`, so this choke does not exist and the rules ` +
          'above forbid the only other way to reach its rail.'
      )
      continue
    }
    const callers = files.filter(
      ({ path, source }) => path !== owner && stripComments(source).includes(call)
    )
    if (callers.length === 0) {
      problems.push(
        `${call} has no caller in packages/ai/src outside \`${owner}\`, so the choke is inert and ` +
          'the rules above forbid a shape nothing produces.'
      )
    }
  }
  return problems
}

/** Rule 6: a metering `.settle(` lives only in the settle owner, and the exceptions are declared. */
export function checkSettleOwner(files) {
  const problems = []
  const used = new Set()

  for (const { path, source } of files) {
    if (path === SETTLE_OWNER) continue
    for (const hit of linesOf(source, '.settle(')) {
      const declared = DECLARED_FOREIGN_SETTLES.find(
        (row) => row.path === path && hit.text.includes(`${row.receiver}.settle(`)
      )
      if (declared !== undefined) {
        used.add(`${declared.path}\u0000${declared.receiver}`)
        continue
      }
      problems.push(
        `${path}:${hit.line}: a \`.settle(\` outside \`${SETTLE_OWNER}\`. Q9's choke is that every ` +
          'settle against the metering rail reads what the engine answered, so a clamp is counted ' +
          'from `clampedBy` rather than re-derived. A settle against another rail entirely is a row ' +
          'in DECLARED_FOREIGN_SETTLES with its reason.'
      )
    }
  }

  for (const row of DECLARED_FOREIGN_SETTLES) {
    if (!used.has(`${row.path}\u0000${row.receiver}`)) {
      problems.push(
        `${row.path}: declares a non-metering \`${row.receiver}.settle(\` that is not there. Delete ` +
          'the row: a declaration left behind by a site that went away is an exemption nobody ' +
          'needs, and it would quietly admit the next settle written through that receiver.'
      )
    }
  }

  return problems
}

/* ------------------------------------------------------------------ Q3's read-site rule */

/** The one reader of the per-chunk token figure, and the one derivation behind it. */
export const TOKEN_ESTIMATOR = 'estimateEmbeddingTokens'
export const TOKEN_ESTIMATOR_MODULE = 'packages/ai/src/cost/cost_gate.ts'
export const TOKEN_DERIVATION = 'embeddingTokensFor'
export const TOKEN_DERIVATION_MODULE = 'packages/ai/src/config/bound_relations.ts'

/** The field whose reads the rule counts, and the shipped default behind it. */
export const TOKEN_KNOB = 'maxEmbeddingTokens'
export const TOKEN_DEFAULT = 'DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK'

/**
 * Blank all three string forms, length-preserving.
 *
 * The generated key list writes `'maxEmbeddingTokens'` out as text, so without this the rule
 * reports the file whose whole job is to name config fields. Length is preserved for the reason
 * B1's strip records: a strip that shortens the text cannot be mixed with anything that counts
 * lines or offsets.
 */
export function stripStrings(text) {
  const blank = (hit) => hit.replace(/[^\n]/g, ' ')
  return text
    .replace(/`(?:\\.|[^`\\])*`/g, blank)
    .replace(/'(?:\\.|[^'\\\n])*'/g, blank)
    .replace(/"(?:\\.|[^"\\\n])*"/g, blank)
}

/**
 * Rule 5 (Q3, D5-I3): the token figure has ONE derivation and the knob is never the whole answer.
 *
 * **ZERO EXEMPTIONS, AND THAT IS WHY THE RAIL ROUTED A SITE IT HAD NOT FILED.** The defect Q3
 * closes is that `maxEmbeddingTokens` WAS the reservation: a free-standing 512, multiplied by a
 * chunk count, with no bound and no divisor behind it. A rule shaped as "no module reads this
 * knob at a reserve site, except these" is worth nothing, because the exception list is where the
 * next one goes. So the rule is that the knob appears only as a FLOOR beside the estimator, and
 * the query-embed site in `retrieval_service.ts` was routed to satisfy it even though round 1
 * never filed it.
 *
 * It holds three things, and the third is the one that stops the other two being decoration:
 *
 *   1. Every module that names the knob or its default also names the estimator on the same line
 *      or within the two lines after it. A read with no estimator beside it is the shipped defect.
 *   2. The estimator is declared once, in the cost rail, and the derivation once, in the config
 *      rail, so the figure boot refuses a configuration against and the figure a reserve site
 *      asks for are the same arithmetic rather than two authors agreeing.
 *   3. ANTI-INERT: the estimator is reached from at least two modules. Q3's whole claim is that
 *      three reserve sites share one figure, and a rule that only forbids goes green the moment
 *      the readers leave.
 *
 * **What it cannot do:** it reads text, so a figure laundered through a local variable in another
 * file escapes it, and it cannot tell a correct derivation from a plausible one. What holds the
 * arithmetic is `behavior_embedding_ingestion.spec.ts` and the offload's own security spec, where
 * the currency figure and the token figure are asserted as the same number arrived at twice.
 */
export function checkTokenFigureIsDerived(files) {
  const problems = []
  let estimatorDeclarations = 0
  let derivationDeclarations = 0
  const readers = new Set()

  for (const { path, source } of files) {
    const bare = stripComments(source)
    if (bare.includes(`export function ${TOKEN_ESTIMATOR}(`)) {
      estimatorDeclarations += 1
      if (path !== TOKEN_ESTIMATOR_MODULE) {
        problems.push(
          `${path}: declares \`${TOKEN_ESTIMATOR}\` and it belongs in ` +
            `\`${TOKEN_ESTIMATOR_MODULE}\`. The token half of a reservation is the cost rail's, ` +
            'beside the currency half it has to agree with.'
        )
      }
    }
    if (bare.includes(`export function ${TOKEN_DERIVATION}(`)) {
      derivationDeclarations += 1
      if (path !== TOKEN_DERIVATION_MODULE) {
        problems.push(
          `${path}: declares \`${TOKEN_DERIVATION}\` and it belongs in ` +
            `\`${TOKEN_DERIVATION_MODULE}\`, where the boot relation reads it too. Two copies of ` +
            'this arithmetic is how the boot refusal and the reserve site stop agreeing.'
        )
      }
    }
    if (path === TOKEN_ESTIMATOR_MODULE || path === TOKEN_DERIVATION_MODULE) continue

    // THE SUBJECT IS DERIVED AND NOT LISTED: a module that reserves against the token quota.
    // That is what the defect is about, and it is why there is no name list here. The validator
    // reads `maxEmbeddingTokens` too, because B1 bounds the field at boot, and bounding a field
    // is the opposite of the defect rather than an instance of it; a name exemption for that file
    // would also have exempted whatever else somebody put in it.
    if (!bare.includes('AI_TOKENS_QUOTA')) continue

    // WHAT COUNTS AS A READ, and the first version counted four things that are not one. A key
    // name inside the generated list is TEXT, so strings are blanked as well as comments, which is
    // the same strip B1's rules use and for the same reason: the mutant corpus writes defects out
    // as text and a generated list writes field names out as text. A DECLARATION is not a read, so
    // `constants.ts` declaring the default and `define_config.ts` declaring the field are not
    // findings. And an IMPORT is not a read either, which is the one of the four that turned out
    // to matter: both reserve-site modules were still importing the default after Q3 stopped
    // using it, so the rule's crudest arm found two dead imports before it was sharpened.
    const lines = stripStrings(bare).split('\n')
    lines.forEach((line, index) => {
      if (!line.includes(TOKEN_KNOB) && !line.includes(TOKEN_DEFAULT)) return
      const trimmed = line.trim()
      // A DECLARATION OF THESE TWO NAMES is not a read, and the exemption says WHICH names. The
      // first version skipped any line starting with `const`, which is the shipped defect's own
      // spelling: `const perChunk = this.deps.config?.maxEmbeddingTokens ?? DEFAULT_...`. Planting
      // that defect back then tripped only the anti-inert arm, which is the one reason it was
      // caught, and it is exactly the class D4 measured twice: the rule pinned a grammar and not
      // the thing.
      if (new RegExp(`^(export\\s+)?(const|let|var)\\s+${TOKEN_DEFAULT}\\b`).test(trimmed)) return
      if (new RegExp(`^(export\\s+)?import\\b`).test(trimmed)) return
      if (new RegExp(`^${TOKEN_KNOB}\\??:`).test(trimmed)) return
      const window = lines.slice(Math.max(0, index - 2), index + 3).join('\n')
      if (window.includes(`${TOKEN_ESTIMATOR}(`)) {
        readers.add(path)
        return
      }
      problems.push(
        `${path}:${index + 1}: reads \`${TOKEN_KNOB}\` with no \`${TOKEN_ESTIMATOR}(\` beside ` +
          'it. That is the shipped defect: the knob WAS the reservation, a free-standing number ' +
          'no bound and no divisor produced, four-fold short in the default posture and about ' +
          '500x short on a `sourceUrl` ingest. It is a FLOOR now, beside the derived figure. ' +
          'This rule has no exemption list on purpose, which is why the rail routed a site it ' +
          'had never filed.'
      )
    })
  }

  if (estimatorDeclarations !== 1) {
    problems.push(
      `${TOKEN_ESTIMATOR_MODULE}: \`${TOKEN_ESTIMATOR}\` is declared ${estimatorDeclarations} ` +
        'time(s) and the rule wants exactly one. Zero means the figure has no owner and the ' +
        'rule above would pass over every site; two means the reserve sites can disagree.'
    )
  }
  if (derivationDeclarations !== 1) {
    problems.push(
      `${TOKEN_DERIVATION_MODULE}: \`${TOKEN_DERIVATION}\` is declared ` +
        `${derivationDeclarations} time(s) and the rule wants exactly one.`
    )
  }
  if (readers.size < 2) {
    problems.push(
      `ANTI-INERT: \`${TOKEN_ESTIMATOR}\` is read beside the knob in ${readers.size} module(s) ` +
        'and Q3 claims three reserve sites share one figure. A rule that only forbids goes green ' +
        'the moment the readers leave, and the state it would then be green over is the defect.'
    )
  }

  return problems
}

/** Every rule over one file set. */
export function auditReserveChoke(files) {
  return [
    ...checkReserveOwners(files),
    ...checkNoForeignCast(files),
    ...checkMintsAreReached(files),
    ...checkSettleOwner(files),
    ...checkTokenFigureIsDerived(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (Q2, the reserve and settle chokes)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditReserveChoke(files)
  const reserves = files.reduce((total, file) => total + linesOf(file.source, '.reserve(').length, 0)
  const settles = files.reduce((total, file) => total + linesOf(file.source, '.settle(').length, 0)
  console.log(
    `check-ai-reserve-choke: ${files.length} AI source file(s), ${reserves} reserve site(s) over ` +
      `${Object.keys(RESERVE_OWNERS).length} declared owner(s), ${settles} settle site(s) with ` +
      `${DECLARED_FOREIGN_SETTLES.length} declared non-metering.`
  )
  if (problems.length > 0) {
    console.error(
      `check-ai-reserve-choke: ${problems.length} violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    'check-ai-reserve-choke: OK (one currency mint carrying the precondition, every token reserve ' +
      'in a declared owner against a token quota, and every metering settle in money.ts).'
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (name, ok) => {
    if (ok) pass += 1
    else {
      fail += 1
      console.error(`  FAIL ${name}`)
    }
  }

  const mint = {
    path: CURRENCY_OWNER,
    source:
      'export async function reserveCostPlan(rail, tenant, plan) {\n' +
      '  if (plan === null) return null\n' +
      '  const reservation = await rail.reserve(tenant, plan.quota, plan.worstCaseMicros)\n' +
      '  return { reservation, plan } as PlacedCostReservation\n' +
      '}\n',
  }
  const money = {
    path: SETTLE_OWNER,
    source:
      'export async function settleTokens(rail, id, r, used, emit) {\n' +
      '  const outcome = await rail.settle(r, used)\n}\n' +
      'export async function settleCostMicros(rail, id, r, micros, emit) {\n' +
      '  const outcome = await rail.settle(r, micros)\n}\n',
  }
  // Q3's rule shares this set, so both reserve-site fixtures carry BOTH subjects, which is what
  // the real files do: a token reserve beside the derived figure it is reserving.
  const derivedHold =
    '  const worstCase = Math.max(\n' +
    '    estimateEmbeddingTokens(chars, settings),\n' +
    '    this.deps.config?.maxEmbeddingTokens ?? 0\n' +
    '  )\n'
  const ingestion = {
    path: 'packages/ai/src/retrieval/embedding_ingestion_service.ts',
    source:
      '  const placed = await reserveCostPlan(this.deps.quota, tenant, plan)\n' +
      derivedHold +
      '  reservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, worstCase)\n' +
      '  await settleTokens(this.deps.quota, tenant.id, reservation, used, emit)\n',
  }
  const retrieval = {
    path: 'packages/ai/src/retrieval/retrieval_service.ts',
    source:
      derivedHold +
      '  reservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, worstCase)\n',
  }
  const spine = {
    path: 'packages/ai/src/stream/stream_extension.ts',
    source:
      '  const placed = await reserveCostPlan(this.#quota, options.tenant, options.cost.plan)\n' +
      '  reservation: await this.#quota.reserve(options.tenant, options.quota, options.worstCase),\n' +
      '  const recorded = await settleCostMicros(this.#quota, run.tenantId, r, micros, emit)\n',
  }
  const ledgers = DECLARED_FOREIGN_SETTLES.map((row) => ({
    path: row.path,
    source: `  await ${row.receiver}.settle(tenant.id, key, value)\n`,
  }))
  // Q3's two declaration files join the clean set, so the composite case at the bottom is over a
  // set every rule can be green on. Rules 1 to 4 read their own subjects and two more files
  // change nothing for them.
  const tokenOwners = [
    {
      path: TOKEN_ESTIMATOR_MODULE,
      source:
        `export function ${TOKEN_ESTIMATOR}(chars, settings) {\n` +
        `  return ${TOKEN_DERIVATION}(chars, settings.charsPerTokenEstimate)\n}\n`,
    },
    {
      path: TOKEN_DERIVATION_MODULE,
      source: `export function ${TOKEN_DERIVATION}(chars, divisor) {\n  return Math.ceil(chars / divisor)\n}\n`,
    },
  ]
  const clean = [mint, money, ingestion, retrieval, spine, ...ledgers, ...tokenOwners]
  const one = (problems) => problems.length === 1

  // Rules 1 to 3.
  check('1 the clean tree passes', checkReserveOwners(clean).length === 0)
  check(
    '1 a reserve in an undeclared file is a finding',
    one(
      checkReserveOwners([
        ...clean,
        { path: 'packages/ai/src/a.ts', source: 'await q.reserve(t, AI_TOKENS_QUOTA, 1)' },
      ])
    )
  )
  check(
    '1 a reserve in a COMMENT is not a finding',
    checkReserveOwners([
      ...clean,
      { path: 'packages/ai/src/a.ts', source: '// never call q.reserve( here' },
    ]).length === 0
  )
  check(
    '1 a declared owner that stopped reserving is a finding',
    (() => {
      const problems = checkReserveOwners([mint, money, ingestion, spine, ...ledgers])
      return problems.length === 1 && problems[0].includes('retrieval_service.ts')
    })()
  )
  check(
    '2 a SECOND reserve in the currency owner is a finding',
    (() => {
      const two = {
        path: CURRENCY_OWNER,
        source: mint.source + 'async function sneak(rail) {\n  await rail.reserve(a, b, c)\n}\n',
      }
      const problems = checkReserveOwners([two, money, ingestion, retrieval, spine, ...ledgers])
      // Two findings and that is the point: the count moved AND the second call is outside the mint.
      return problems.length === 2 && problems.some((p) => p.includes('exactly one'))
    })()
  )
  check(
    '2 ONE reserve moved out of the mint is still a finding, because a count is not a locator',
    (() => {
      const moved = {
        path: CURRENCY_OWNER,
        source:
          'export async function reserveCostPlan(rail, tenant, plan) {\n  return place(rail)\n}\n' +
          'async function place(rail) {\n  return await rail.reserve(a, b, c)\n}\n',
      }
      const problems = checkReserveOwners([moved, money, ingestion, retrieval, spine, ...ledgers])
      return problems.length === 1 && problems[0].includes("outside `reserveCostPlan`'s body")
    })()
  )
  check(
    '2 a deleted mint is a finding',
    (() => {
      const gone = {
        path: CURRENCY_OWNER,
        source: 'async function place(rail) {\n  return await rail.reserve(a, b, c)\n}\n',
      }
      return checkReserveOwners([gone, money, ingestion, retrieval, spine, ...ledgers]).some((p) =>
        p.includes('no `function reserveCostPlan(`')
      )
    })()
  )
  check(
    '3 a currency reserve hidden in a token owner is a finding',
    (() => {
      const sneaky = {
        path: 'packages/ai/src/retrieval/retrieval_service.ts',
        source: '  await this.deps.quota.reserve(tenant, AI_COST_QUOTA, micros)\n',
      }
      const problems = checkReserveOwners([mint, money, ingestion, sneaky, spine, ...ledgers])
      return problems.length === 1 && problems[0].includes('must name')
    })()
  )
  check(
    '3 the spine’s narrowed `options.quota` is admitted',
    checkReserveOwners(clean).length === 0
  )
  check(
    '3 a reserve with no argument on its line is REPORTED, never skipped',
    (() => {
      const reflow = {
        path: 'packages/ai/src/retrieval/retrieval_service.ts',
        source: '  reservation = await this.deps.quota.reserve(\n    tenant,\n    AI_TOKENS_QUOTA\n  )\n',
      }
      const problems = checkReserveOwners([mint, money, ingestion, reflow, spine, ...ledgers])
      return problems.length === 1 && problems[0].includes('cannot read its quota')
    })()
  )

  // Rule 4.
  check('4 the clean tree passes', checkNoForeignCast(clean).length === 0)
  check("4 the mint's own cast is not a finding", checkNoForeignCast([mint]).length === 0)
  check(
    '4 a foreign cast is a finding',
    one(
      checkNoForeignCast([
        { path: 'packages/ai/src/a.ts', source: 'const x = y as PlacedCostReservation' },
      ])
    )
  )
  check(
    '4 the angle-bracket form is a finding',
    one(
      checkNoForeignCast([
        { path: 'packages/ai/src/a.ts', source: 'const x = <PlacedCostReservation>y' },
      ])
    )
  )
  check(
    '4 a cast in a comment is not a finding',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: '// y as PlacedCostReservation is forbidden' },
    ]).length === 0
  )

  // Rule 5.
  check('5 the clean tree passes', checkMintsAreReached(clean).length === 0)
  check(
    '5 a mint with no outside caller is a finding',
    (() => {
      const problems = checkMintsAreReached([mint, money, retrieval])
      return problems.some((p) => p.includes('reserveCostPlan( has no caller'))
    })()
  )
  check(
    '5 a deleted mint is a finding naming its owner',
    (() => {
      const empty = { path: SETTLE_OWNER, source: 'export const nothing = 1\n' }
      const problems = checkMintsAreReached([mint, empty, ingestion, retrieval, spine])
      return problems.length === 2 && problems[0].includes(SETTLE_OWNER)
    })()
  )
  check(
    '5 a caller inside the owner module does not count',
    (() => {
      const self = {
        path: SETTLE_OWNER,
        source: money.source + 'const again = settleTokens(a, b, c, d, e)\n',
      }
      const problems = checkMintsAreReached([mint, self, ingestion, retrieval, spine])
      return problems.length === 0
    })()
  )

  // Rule 6.
  check('6 the clean tree passes', checkSettleOwner(clean).length === 0)
  check(
    '6 an undeclared settle is a finding',
    one(
      checkSettleOwner([
        ...clean,
        { path: 'packages/ai/src/a.ts', source: 'await rail.settle(r, n)' },
      ])
    )
  )
  check(
    '6 a settle in the owner module is not a finding',
    // Over the owner ALONE the two declared rows are absent, and the both-directions half reports
    // that, correctly. The claim here is the narrow one: nothing is reported against the owner.
    checkSettleOwner([money]).every((problem) => !problem.includes(SETTLE_OWNER))
  )
  check(
    '6 a DECLARED foreign settle is admitted',
    checkSettleOwner([money, ...ledgers]).length === 0
  )
  check(
    '6 a declared row whose site is gone is a finding',
    (() => {
      const problems = checkSettleOwner([money, ledgers[0]])
      return problems.length === 1 && problems[0].includes(DECLARED_FOREIGN_SETTLES[1].path)
    })()
  )
  check(
    '6 a SECOND settle through the same declared receiver is admitted, which is the rule’s limit',
    // Stated as a case rather than left to a reader: the declaration is by receiver and not by
    // line, so another settle through the same receiver in the same file passes. That is the
    // residue, and it is one small class: both sites are the action ledger's own rail.
    checkSettleOwner([
      money,
      {
        path: DECLARED_FOREIGN_SETTLES[0].path,
        source: '  await ledger.settle(a, b, c)\n  await ledger.settle(d, e, f)\n',
      },
      ledgers[1],
    ]).length === 0
  )
  check(
    '6 a settle in a comment is not a finding',
    checkSettleOwner([money, ...ledgers, { path: 'packages/ai/src/a.ts', source: '// rail.settle(x)' }])
      .length === 0
  )

  // The span reader, which rule 2 rests on.
  check(
    'span reads a top-level function',
    (() => {
      const span = spanOfFunction('const a = 1\nfunction f() {\n  body()\n}\nconst b = 2\n', 'f')
      return span?.from === 2 && span?.to === 4
    })()
  )
  check('span is null for an absent function', spanOfFunction('const a = 1\n', 'f') === null)
  check(
    'span runs to the end when the close is missing',
    spanOfFunction('function f() {\n  body()\n', 'f')?.to === 3
  )

  /* ---------------------------------------------------------------- rule 5 (Q3) */

  // The same two owners the shared clean set carries, rather than a second pair: two fixtures for
  // one subject is how a self-test comes to pass over a shape the real rule never sees.
  const [estimator, derivation] = tokenOwners
  const siteA = {
    path: 'packages/ai/src/retrieval/embedding_ingestion_service.ts',
    source: `const q = AI_TOKENS_QUOTA\nconst hold = Math.max(\n  ${TOKEN_ESTIMATOR}(chars, settings),\n  config?.${TOKEN_KNOB} ?? 0\n)\n`,
  }
  const siteB = {
    path: 'packages/ai/src/retrieval/retrieval_service.ts',
    source: `const q = AI_TOKENS_QUOTA\nconst hold = Math.max(\n  ${TOKEN_ESTIMATOR}(chars, settings),\n  config?.${TOKEN_KNOB} ?? 0\n)\n`,
  }
  const tokenClean = [estimator, derivation, siteA, siteB]

  check('5 the clean set passes', checkTokenFigureIsDerived(tokenClean).length === 0)
  check(
    '5 the shared clean set passes, which is the one every rule is judged on',
    checkTokenFigureIsDerived(clean).length === 0
  )
  check(
    '5 the shipped defect is caught, and the finding names the file',
    (() => {
      const shipped = {
        path: siteB.path,
        source: `const q = AI_TOKENS_QUOTA\nconst perChunk = config?.${TOKEN_KNOB} ?? ${TOKEN_DEFAULT}\n`,
      }
      const problems = checkTokenFigureIsDerived([estimator, derivation, siteA, shipped])
      return problems.some((p) => p.includes(siteB.path) && p.includes('no `'))
    })()
  )
  check(
    '5 a local `const` is NOT exempt, which the first version got wrong',
    // The exemption is for a declaration of the DEFAULT's own name. Written as "any line starting
    // with const" it exempted the defect's own spelling, and planting the defect back then tripped
    // only the anti-inert arm.
    checkTokenFigureIsDerived([
      estimator,
      derivation,
      siteA,
      {
        path: siteB.path,
        source: `const q = AI_TOKENS_QUOTA\nconst perChunk = config?.${TOKEN_KNOB} ?? 512\n`,
      },
    ]).some((p) => p.includes(siteB.path))
  )
  check(
    "5 the DEFAULT's own declaration is not a read",
    checkTokenFigureIsDerived([
      ...tokenClean,
      {
        path: 'packages/ai/src/config/constants.ts',
        source: `const q = AI_TOKENS_QUOTA\nexport const ${TOKEN_DEFAULT} = Math.ceil(a / b)\n`,
      },
    ]).length === 0
  )
  check(
    '5 the field name inside a STRING is not a read',
    checkTokenFigureIsDerived([
      ...tokenClean,
      {
        path: 'packages/ai/src/config/config_keys.generated.ts',
        source: `const q = AI_TOKENS_QUOTA\nconst keys = ['${TOKEN_KNOB}', 'maxChunkChars']\n`,
      },
    ]).length === 0
  )
  check(
    '5 a module that does not reserve the token quota is out of subject',
    // The validator bounds this field at boot, which is the opposite of the defect, and the
    // subject is DERIVED from `AI_TOKENS_QUOTA` rather than exempting that file by name.
    checkTokenFigureIsDerived([
      ...tokenClean,
      {
        path: 'packages/ai/src/config/validate_config.ts',
        source: `assertBoundedInteger('embedding.${TOKEN_KNOB}', embedding.${TOKEN_KNOB}, MAX)\n`,
      },
    ]).length === 0
  )
  check(
    '5 a SECOND estimator is a finding',
    checkTokenFigureIsDerived([
      ...tokenClean,
      {
        path: 'packages/ai/src/retrieval/elsewhere.ts',
        source: `export function ${TOKEN_ESTIMATOR}(chars) {\n  return chars\n}\n`,
      },
    ]).some((p) => p.includes('elsewhere.ts'))
  )
  check(
    '5 a SECOND copy of the derivation is a finding',
    checkTokenFigureIsDerived([
      ...tokenClean,
      {
        path: 'packages/ai/src/cost/elsewhere.ts',
        source: `export function ${TOKEN_DERIVATION}(chars, d) {\n  return chars / d\n}\n`,
      },
    ]).some((p) => p.includes('stop agreeing'))
  )
  check(
    '5 a MISSING estimator is a refusal rather than a pass over every site',
    checkTokenFigureIsDerived([derivation, siteA, siteB]).some((p) =>
      p.includes('declared 0 time(s)')
    )
  )
  check(
    '5 ANTI-INERT: one reader left is a finding even with nothing forbidden',
    checkTokenFigureIsDerived([estimator, derivation, siteA]).some((p) =>
      p.includes('ANTI-INERT')
    )
  )

  // All rules.
  check('all pass over the clean tree', auditReserveChoke(clean).length === 0)

  console.log(`check-ai-reserve-choke self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
