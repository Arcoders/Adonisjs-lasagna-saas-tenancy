/**
 * ABI-03's scan: no third-party type appears in any published signature without a row that says why.
 *
 * `03-abi.md`'s ABI-03 named this file in its own mechanism field and the file did not exist, which
 * section G of `WAVE-2-2026-10-31-the-carry.md` measured as having no name in any document at all:
 * a scan nobody can name cannot have a register row, an anchor or a wave. ABI-03 then said, in its
 * own words, that until the scan is written "the allowlist is a partition declared in prose rather
 * than an array a run reads", and that the goldens hold foreign identifiers "that nothing compares
 * against it". This is the run, and `packages/sol/abi-foreign-types.json` is the array.
 *
 * THE SUBJECT IS THE GOLDENS AND NOT THE SOURCE, which is the first thing to know. api-extractor
 * emits one `import { X } from 'module'` line per foreign type that a PUBLISHED signature reaches,
 * so the nineteen goldens already are the answer to "what leaks", computed by the tool that defines
 * the published surface. A scan over `src` would have to resolve every identifier itself and would
 * disagree with the goldens on exactly the cases that matter, which is the second reader for one fact
 * this bundle refuses everywhere else. The cost is that the goldens must be current, and that is
 * `check-api-report.mjs`'s subject rather than this gate's.
 *
 * WHAT THE PARTITION IS FOR, because a reader meeting three lists will ask. ABI-03's mechanism used
 * to describe ONE array that only shrinks, and it described two different things at once: a
 * third-party runtime library reached through a signature, which is a dependency sol should not have,
 * and a framework type sol's own mechanism HANDS a consumer. Conflating them made the question
 * unanswerable, because SCP-04 publishes a branded Lucid transaction the day it lands and a
 * shrink-only array would have refused it. The decision of 2026-11-01 partitioned it: `classOne` only
 * shrinks, `classTwo` can grow but every row NAMES the invariant whose mechanism does the handing,
 * and `owes` is the declared debt for the pairs that have neither.
 *
 * THE RATCHET STARTS FROM WHAT IS, which is a choice and not an oversight. Measured here on
 * 2026-11-04: 23 distinct (module, type) pairs over 15 modules, where the decision measured 20 over
 * 14 three commits earlier. **Re-measured on 2026-11-06 at 22 over 15**, and the cause is recorded
 * rather than the number quietly replaced: `044cf63` deleted the `ModelObject` row because the type
 * stopped being reachable once `PlanDefinition` and `PlansConfig` left `/types`. The subject shrank
 * by one legitimately, which is the ratchet working; what was wrong was that the number was written in
 * this file at all, and `subjectOf` below derives it from the ledger. Landing this gate with an empty
 * array would have made it red over twenty-three pairs on its first run with no path to green, which is
 * the state a gate gets silenced in. So the array holds what the surface holds, the 15 pairs with no invariant are declared debt
 * with a wave, and what the gate buys from today is that a NEW pair is red and a row that stopped
 * being true is red too.
 *
 * THE SIX RULES.
 *   1. EVERY FOREIGN PAIR HAS A ROW, in exactly one partition. A pair in a golden with no row is the
 *      violation this gate exists for: a new third-party type reaching the published surface.
 *   2. AND EVERY ROW HAS ITS PAIR. A row naming a pair no golden carries is red, which is the
 *      direction a hand-kept allowlist never fails in and the one that makes `only shrinks` real: a
 *      `classOne` row cannot outlive the signature it was written for.
 *   3. A PAIR IS IN ONE PARTITION ONLY. Two rows for one pair is two answers, and the gate would
 *      otherwise accept whichever it read first.
 *   4. THE PARTITION MATCHES THE MODULE. A `classTwo` row's module is `@adonisjs/`, because that
 *      partition is for FRAMEWORK types; a `classOne` row's is not; a `platform` row's begins
 *      `node:`. Without this rule the shrink rule is decorative: moving `bentocache` into `classTwo`
 *      with a plausible sentence would buy it a permanent home.
 *   5. A `classTwo` ROW'S INVARIANT EXISTS AND ITS BLOCK NAMES THE TYPE. The id has to resolve in
 *      `INVARIANTS.md` and the block it points at has to contain the type's name. WHAT THIS CANNOT
 *      CHECK, said out loud rather than implied: whether that invariant's MECHANISM is the one doing
 *      the handing. A row naming an invariant that merely mentions the type in passing clears this
 *      rule, and the `owes` partition is where several pairs sit for exactly that reason, with the
 *      distinction written in their rows. That is the same footing `check-isthmus-pillar.mjs` states
 *      about copied rows and `check-inputs-adjudicated.mjs` about adjudications.
 *   6. `classOne` IS AT OR BELOW ITS CEILING, and every `owes` row carries a wave and a reason. The
 *      ceiling is a number in the ledger, so raising it is a diff a reviewer reads rather than
 *      something this gate can forbid; it is on the footing `invariant-bodies.hash.json` and
 *      `census-derivations.json` are already on, and all three say so.
 *
 * Run: `node scripts/check-abi-foreign-types.mjs [--package <dir>]`
 *      `node scripts/check-abi-foreign-types.mjs --self-test`
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** Where the goldens live inside the package, which is api-extractor's own output directory. */
export const ETC = 'etc'

/** The ledger this gate reads, beside the five others the package already carries. */
export const LEDGER = 'abi-foreign-types.json'

/** The generated table every invariant id is resolved against. */
export const INVARIANTS = 'design/sol-build/INVARIANTS.md'

/** The partitions, in the order a failure should mention them. */
export const PARTITIONS = ['classOne', 'classTwo', 'owes', 'platform']

/**
 * What the derivation over the 19 goldens must yield, read from the ledger rather than typed here.
 *
 * WHY IT IS DERIVED, AND THE HISTORY IS THE ARGUMENT. It was `real.pairs === 23` inline in a case,
 * then a declared constant of 22 over 15 once `044cf63` took a row out, and then CTR-02 and CTR-09
 * took the two `bentocache` rows out and the constant was stale again at 20 over 14, with this gate's
 * plain run green throughout. Giving the number a better home did not stop it rotting, because it was
 * a second copy of a fact the ledger already holds: rules 1 and 2 hold the goldens and the rows equal
 * in both directions, so the ledger IS the count and a change of surface already moves it in a diff.
 *
 * Equality rather than a minimum, for the reason `DEPARTED_FLOOR` carries: a derivation that can
 * quietly become empty is the shape `check-evidence-corpus.mjs` rule 9 exists for. A golden reader
 * whose expression stopped matching yields zero pairs against a ledger that still has its rows, so
 * the equality is red, and the case beside it refuses a ledger with nothing in it.
 */
export function subjectOf(ledger) {
  const keys = PARTITIONS.flatMap((partition) => Object.keys(ledger[partition] ?? {}))
  return { pairs: keys.length, modules: new Set(keys.map((key) => key.split('::')[0])).size }
}

/** One pair key, so a golden and a row compare as strings. */
export const keyOf = (module, type) => `${module}::${type}`

/**
 * Every foreign (module, type) pair the goldens carry, with which goldens carry it.
 *
 * The line shape is api-extractor's, not sol's: the header of every one of these files says
 * `Do not edit this file`, and the imports are emitted one per module at the top of the code fence.
 * A line-anchored read is right here for the same reason it would be wrong over hand-written source.
 */
export function foreignPairsIn(goldens) {
  const pairs = new Map()
  for (const [file, text] of goldens) {
    for (const line of text.matchAll(/^import(?:\s+type)?\s+\{([^}]*)\}\s+from\s+'([^']+)';?$/gm)) {
      const module = line[2]
      for (const raw of line[1].split(',')) {
        const name = raw
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)[0]
          .trim()
        if (name === '') continue
        const key = keyOf(module, name)
        if (!pairs.has(key)) pairs.set(key, { module, type: name, goldens: new Set() })
        pairs.get(key).goldens.add(file)
      }
    }
  }
  return pairs
}

/** Every invariant id the generated table carries, with the document and line it points at. */
export function invariantIndex(text) {
  const out = new Map()
  for (const row of text.matchAll(/^\|\s*`([A-Z]{3}-\d\d)`\s*\|\s*`([^`:]+):(\d+)`/gm)) {
    out.set(row[1], { doc: row[2], line: Number(row[3]) })
  }
  return out
}

/** The body of one invariant block, from its document, so rule 5 can look for a type in it. */
export function blockBodyOf(docText, startLine) {
  const lines = docText.split('\n')
  const from = Math.max(0, startLine - 1)
  const out = []
  for (let i = from; i < lines.length; i += 1) {
    if (i > from && /^\*\*[A-Z]{3}-\d\d\.\s/.test(lines[i])) break
    if (i > from && /^## /.test(lines[i])) break
    out.push(lines[i])
  }
  return out.join('\n')
}

/**
 * Whether a block NAMES a type, as a whole word rather than as a substring.
 *
 * THIS RULE'S OWN FIRST RUN OVER THE REAL LEDGER FORCED THE WORD BOUNDARY, and the case is worth
 * keeping. A row claimed `@adonisjs/queue::Job` was handed over by BGD-04, and a substring test
 * cleared it because that block names `TenantJob` twice and the framework's bare `Job` never.
 * `TenantJob` is sol's OWN wrapper, so the evidence admitting the framework's type was the very type
 * meant to replace it. A rule that accepts its own counter-example is worse than no rule. Every type
 * here is a TypeScript identifier, so the boundary needs no escaping and the test stays readable.
 */
export function namesTheType(body, type) {
  return new RegExp(`\\b${type}\\b`).test(body)
}

/** The whole judgement, over injectable inputs so the self-test can patch any one of them. */
export function judge(options = {}) {
  const {
    root = ROOT,
    packageDir = join(root, 'packages', 'sol'),
    read = (p) => readFileSync(p, 'utf8'),
    list = readdirSync,
  } = options
  const violations = []

  let ledger
  try {
    ledger = JSON.parse(read(join(packageDir, LEDGER)))
  } catch (error) {
    return { violations: [`${LEDGER} is not readable JSON: ${(error && error.message) || error}`] }
  }

  const etcDir = join(packageDir, ETC)
  const names = existsSync(etcDir) ? list(etcDir).filter((f) => f.endsWith('.api.md')).sort() : []
  if (names.length === 0) {
    return { violations: [`no golden in ${ETC}, so this run would pass over nothing`] }
  }
  const goldens = names.map((f) => [f, read(join(etcDir, f))])
  const pairs = foreignPairsIn(goldens)

  // ---- Rule 3: one partition per pair ----------------------------------------------------------
  const rowOf = new Map()
  for (const partition of PARTITIONS) {
    for (const key of Object.keys(ledger[partition] ?? {})) {
      if (rowOf.has(key)) {
        violations.push(
          `rule 3: ${key} has a row in ${rowOf.get(key).partition} and in ${partition}. Two rows are ` +
            `two answers, and this gate would otherwise accept whichever it read first`
        )
        continue
      }
      rowOf.set(key, { partition, row: ledger[partition][key] })
    }
  }

  // ---- Rule 1: every pair has a row ------------------------------------------------------------
  for (const [key, found] of pairs) {
    if (!rowOf.has(key)) {
      violations.push(
        `rule 1: ${found.type} from ${found.module} reaches a published signature in ` +
          `${[...found.goldens].sort().join(', ')} and ${LEDGER} has no row for it. A third-party type ` +
          `on the published surface is a dependency a consumer inherits, so it needs a partition and ` +
          `a reason, or the signature needs sol's own type in front of it`
      )
    }
  }

  // ---- Rule 2: every row has its pair ----------------------------------------------------------
  for (const [key, { partition }] of rowOf) {
    if (!pairs.has(key)) {
      violations.push(
        `rule 2: ${LEDGER} declares ${key} in ${partition} and no golden carries it. A row that ` +
          `outlived the signature it was written for is how an allowlist stops shrinking`
      )
    }
  }

  // ---- Rule 4: the partition matches the module ------------------------------------------------
  for (const [key, { partition, row }] of rowOf) {
    const module = key.slice(0, key.indexOf('::'))
    const framework = module.startsWith('@adonisjs/')
    const platform = module.startsWith('node:')
    if (partition === 'classTwo' && !framework) {
      violations.push(
        `rule 4: ${key} is in classTwo and ${module} is not an @adonisjs/ module. classTwo is for ` +
          `FRAMEWORK types sol hands a consumer, and without this rule the shrink rule is decorative: ` +
          `a library moved here with a plausible sentence would have a permanent home`
      )
    }
    if (partition === 'classOne' && framework) {
      violations.push(
        `rule 4: ${key} is in classOne and ${module} IS an @adonisjs/ module. classOne is the set ` +
          `12-contracts.md empties by putting sol's own interfaces in front of third-party libraries, ` +
          `and the framework is not one of those`
      )
    }
    if (partition === 'platform' && !platform) {
      violations.push(`rule 4: ${key} is in platform and ${module} is not a node: builtin`)
    }
    if (platform && partition !== 'platform') {
      violations.push(
        `rule 4: ${key} is a node: builtin and sits in ${partition}. The platform is not a third ` +
          `party: engines.node declares it, and ABI-03's statement is about THIRD-party types`
      )
    }
    if (partition === 'owes' && (typeof row?.wave !== 'number' || typeof row?.why !== 'string')) {
      violations.push(`rule 6: ${key} is declared debt with no wave or no reason`)
    }
    if (partition !== 'owes' && typeof row?.why !== 'string') {
      violations.push(`rule 6: ${key} has no reason`)
    }
  }

  // ---- Rule 5: a classTwo row's invariant exists and its block names the type -------------------
  const index = invariantIndex(read(join(root, INVARIANTS)))
  const docCache = new Map()
  for (const [key, { partition, row }] of rowOf) {
    if (partition !== 'classTwo') continue
    const id = row?.invariant
    if (typeof id !== 'string' || id === '') {
      violations.push(
        `rule 5: ${key} is in classTwo and names no invariant. A classTwo row names the invariant ` +
          `whose mechanism puts that type in a consumer's hands, and convenience has no invariant to ` +
          `name`
      )
      continue
    }
    const at = index.get(id)
    if (!at) {
      violations.push(`rule 5: ${key} names ${id} and INVARIANTS.md has no such invariant`)
      continue
    }
    const docPath = join(root, 'design', 'sol-build', at.doc)
    if (!docCache.has(docPath)) {
      docCache.set(docPath, existsSync(docPath) ? read(docPath) : undefined)
    }
    const docText = docCache.get(docPath)
    if (docText === undefined) {
      violations.push(`rule 5: ${key} names ${id}, whose document ${at.doc} is not readable`)
      continue
    }
    const type = key.slice(key.indexOf('::') + 2)
    // A WORD BOUNDARY AND NOT A SUBSTRING, which this rule's own first run over the real ledger
    // forced. The row claiming `@adonisjs/queue::Job` was substantiated by BGD-04 cleared a substring
    // test because that block names `TenantJob` twice, and `TenantJob` is sol's OWN wrapper: the
    // evidence for the claim was the very type that replaces it. A rule that accepts its own
    // counter-example is worse than no rule.
    if (!namesTheType(blockBodyOf(docText, at.line), type)) {
      violations.push(
        `rule 5: ${key} names ${id} and that block does not name ${type}. The row is a claim about ` +
          `which mechanism hands the type over, and a block that never mentions it cannot be making it`
      )
    }
  }

  // ---- Rule 6: the ceiling ----------------------------------------------------------------------
  const classOne = Object.keys(ledger.classOne ?? {}).length
  const ceiling = ledger.classOneCeiling
  if (typeof ceiling !== 'number') {
    violations.push(`rule 6: ${LEDGER} declares no classOneCeiling`)
  } else if (classOne > ceiling) {
    violations.push(
      `rule 6: classOne holds ${classOne} row(s) against a ceiling of ${ceiling}. The ceiling only ` +
        `comes down: 12-contracts.md empties this partition, and raising the number is a diff a ` +
        `reviewer reads rather than something this gate can forbid`
    )
  }

  return {
    violations,
    pairs: pairs.size,
    modules: new Set([...pairs.values()].map((p) => p.module)).size,
    goldens: names.length,
    counts: Object.fromEntries(
      PARTITIONS.map((p) => [p, Object.keys(ledger[p] ?? {}).length])
    ),
  }
}

function main(argv) {
  const at = argv.indexOf('--package')
  const packageDir = at === -1 ? join(ROOT, 'packages', 'sol') : argv[at + 1]
  const out = judge({ packageDir })
  for (const v of out.violations) console.error(`VIOLATION  ${v}`)
  console.log(
    `check-abi-foreign-types: ${out.pairs ?? 0} foreign (module, type) pair(s) over ` +
      `${out.modules ?? 0} module(s) in ${out.goldens ?? 0} golden(s); ` +
      `${JSON.stringify(out.counts ?? {})}; ${out.violations.length} violation(s)`
  )
  if (out.violations.length > 0) process.exit(1)
}

function selfTest() {
  let cases = 0
  const failures = []
  const say = (what, ok, detail = '') => {
    cases += 1
    if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ''}`)
  }

  const scratch = mkdtempSync(join(tmpdir(), 'abi-foreign-'))
  try {
    const realLedger = JSON.parse(readFileSync(join(ROOT, 'packages', 'sol', LEDGER), 'utf8'))
    const realInvariants = readFileSync(join(ROOT, INVARIANTS), 'utf8')

    /** A tiny world: one golden, one ledger, and the real invariant table. */
    const world = (ledger, goldenBody) => {
      const dir = join(scratch, `w${cases}`)
      mkdirSync(join(dir, ETC), { recursive: true })
      writeFileSync(join(dir, LEDGER), JSON.stringify(ledger, null, 2))
      writeFileSync(join(dir, ETC, 'sol.x.api.md'), goldenBody)
      return judge({ packageDir: dir })
    }
    const GOLDEN = (lines) => `## API Report\n\n\`\`\`ts\n\n${lines.join('\n')}\n\n// @public\nexport const x = 1;\n\`\`\`\n`

    // ---- The null run -----------------------------------------------------------------------
    let out = world(
      {
        classOneCeiling: 1,
        classOne: { 'luxon::DateTime': { why: 'x', permanent: true } },
        classTwo: {},
        owes: {},
        platform: {},
      },
      GOLDEN(["import type { DateTime } from 'luxon';"])
    )
    say('a pair with a matching row is clean', out.violations.length === 0, JSON.stringify(out.violations))
    say('and the pair is counted', out.pairs === 1, String(out.pairs))

    // ---- Rule 1 -----------------------------------------------------------------------------
    out = world(
      { classOneCeiling: 0, classOne: {}, classTwo: {}, owes: {}, platform: {} },
      GOLDEN(["import { BentoCache } from 'bentocache';"])
    )
    say('a pair with no row is red', out.violations.some((v) => v.includes('rule 1') && v.includes('BentoCache')))

    // ---- Rule 2 -----------------------------------------------------------------------------
    out = world(
      {
        classOneCeiling: 1,
        classOne: { 'opossum::CircuitBreaker': { why: 'x' } },
        classTwo: {},
        owes: {},
        platform: {},
      },
      GOLDEN([])
    )
    say(
      'a row no golden carries is red, which is how the array shrinks',
      out.violations.some((v) => v.includes('rule 2') && v.includes('opossum'))
    )

    // ---- Rule 3 -----------------------------------------------------------------------------
    out = world(
      {
        classOneCeiling: 1,
        classOne: { 'luxon::DateTime': { why: 'x' } },
        classTwo: {},
        owes: { 'luxon::DateTime': { wave: 6, why: 'x' } },
        platform: {},
      },
      GOLDEN(["import type { DateTime } from 'luxon';"])
    )
    say('a pair in two partitions is red', out.violations.some((v) => v.includes('rule 3')))

    // ---- Rule 4 -----------------------------------------------------------------------------
    out = world(
      {
        classOneCeiling: 1,
        classOne: {},
        classTwo: { 'bentocache::BentoCache': { invariant: 'ABI-03', why: 'x' } },
        owes: {},
        platform: {},
      },
      GOLDEN(["import { BentoCache } from 'bentocache';"])
    )
    say(
      'a third-party library in classTwo is red, which is the back door',
      out.violations.some((v) => v.includes('rule 4') && v.includes('not an @adonisjs/ module'))
    )
    out = world(
      {
        classOneCeiling: 1,
        classOne: { '@adonisjs/lucid/orm::BaseModel': { why: 'x' } },
        classTwo: {},
        owes: {},
        platform: {},
      },
      GOLDEN(["import { BaseModel } from '@adonisjs/lucid/orm';"])
    )
    say(
      'a framework type in classOne is red too',
      out.violations.some((v) => v.includes('rule 4') && v.includes('IS an @adonisjs/ module'))
    )
    out = world(
      {
        classOneCeiling: 1,
        classOne: { 'node:net::LookupFunction': { why: 'x' } },
        classTwo: {},
        owes: {},
        platform: {},
      },
      GOLDEN(["import type { LookupFunction } from 'node:net';"])
    )
    say(
      'a node: builtin outside platform is red',
      out.violations.some((v) => v.includes('rule 4') && v.includes('not a third'))
    )

    // ---- Rule 5 -----------------------------------------------------------------------------
    out = world(
      {
        classOneCeiling: 0,
        classOne: {},
        classTwo: { '@adonisjs/core/http::HttpContext': { why: 'x' } },
        owes: {},
        platform: {},
      },
      GOLDEN(["import type { HttpContext } from '@adonisjs/core/http';"])
    )
    say('a classTwo row naming no invariant is red', out.violations.some((v) => v.includes('names no invariant')))
    out = world(
      {
        classOneCeiling: 0,
        classOne: {},
        classTwo: { '@adonisjs/core/http::HttpContext': { invariant: 'ZZZ-99', why: 'x' } },
        owes: {},
        platform: {},
      },
      GOLDEN(["import type { HttpContext } from '@adonisjs/core/http';"])
    )
    say('a classTwo row naming no REAL invariant is red', out.violations.some((v) => v.includes('no such invariant')))
    out = world(
      {
        classOneCeiling: 0,
        classOne: {},
        classTwo: { '@adonisjs/core/http::HttpContext': { invariant: 'ABI-01', why: 'x' } },
        owes: {},
        platform: {},
      },
      GOLDEN(["import type { HttpContext } from '@adonisjs/core/http';"])
    )
    say(
      'a classTwo row whose invariant does not name the type is red',
      out.violations.some((v) => v.includes('does not name HttpContext')),
      JSON.stringify(out.violations)
    )
    say(
      'and the real SCP-04 block DOES name the transaction type, so the live row stands',
      (() => {
        const index = invariantIndex(realInvariants)
        const at = index.get('SCP-04')
        if (!at) return false
        const doc = readFileSync(join(ROOT, 'design', 'sol-build', at.doc), 'utf8')
        return blockBodyOf(doc, at.line).includes('TransactionClientContract')
      })()
    )

    // ---- Rule 6 -----------------------------------------------------------------------------
    out = world(
      {
        classOneCeiling: 0,
        classOne: { 'luxon::DateTime': { why: 'x' } },
        classTwo: {},
        owes: {},
        platform: {},
      },
      GOLDEN(["import type { DateTime } from 'luxon';"])
    )
    say('classOne above its ceiling is red', out.violations.some((v) => v.includes('against a ceiling')))
    out = world(
      {
        classOne: { 'luxon::DateTime': { why: 'x' } },
        classTwo: {},
        owes: {},
        platform: {},
      },
      GOLDEN(["import type { DateTime } from 'luxon';"])
    )
    say('a ledger with no ceiling is red', out.violations.some((v) => v.includes('no classOneCeiling')))
    out = world(
      {
        classOneCeiling: 0,
        classOne: {},
        classTwo: {},
        owes: { 'luxon::DateTime': { why: 'no wave here' } },
        platform: {},
      },
      GOLDEN(["import type { DateTime } from 'luxon';"])
    )
    say('declared debt with no wave is red', out.violations.some((v) => v.includes('no wave')))

    // ---- The readers --------------------------------------------------------------------------
    say(
      'an aliased import is read by its source name',
      foreignPairsIn([['x', "import type { A as B } from 'm';"]]).has('m::A')
    )
    say(
      'a multi-name import yields every name',
      foreignPairsIn([['x', "import type { A, B } from 'm';"]]).size === 2
    )
    say(
      'a mixed type-and-value clause is read',
      foreignPairsIn([['x', "import { type A, B } from 'm';"]]).has('m::A')
    )
    say(
      'an import inside prose rather than at a line start is not a pair',
      foreignPairsIn([['x', "the line `import { A } from 'm';` explains it"]]).size === 0
    )
    say('a golden with no import yields nothing', foreignPairsIn([['x', 'export const y = 1']]).size === 0)
    say(
      'a malformed ledger REFUSES rather than passing over nothing',
      judge({
        packageDir: (() => {
          const dir = join(scratch, 'bad')
          mkdirSync(join(dir, ETC), { recursive: true })
          writeFileSync(join(dir, LEDGER), '{ not json')
          writeFileSync(join(dir, ETC, 'sol.x.api.md'), GOLDEN([]))
          return dir
        })(),
      }).violations.some((v) => v.includes('not readable JSON'))
    )
    say(
      'a package with no golden REFUSES rather than reporting clean',
      judge({
        packageDir: (() => {
          const dir = join(scratch, 'nogolden')
          mkdirSync(dir, { recursive: true })
          writeFileSync(join(dir, LEDGER), JSON.stringify(realLedger))
          return dir
        })(),
      }).violations.some((v) => v.includes('pass over nothing'))
    )

    // ---- The real package, which is the case that finds things ---------------------------------
    const real = judge()
    say(`real: every foreign pair in the 19 goldens has a row`, real.violations.length === 0, JSON.stringify(real.violations))
    const subject = subjectOf(realLedger)
    say(
      'real: and the subject is the pairs and the modules the ledger declares, read from the goldens',
      real.pairs === subject.pairs && real.modules === subject.modules,
      `${real.pairs} / ${real.modules} against ${subject.pairs} / ${subject.modules}`
    )
    say('real: and it is not empty, so the equality above is about something', subject.pairs > 0, `${subject.pairs}`)
    // AT the ceiling and not merely under it, which is stricter than rule 6 on purpose: a `classOne`
    // row that leaves has to lower the ceiling in the same diff, or the room it left can be refilled.
    say(
      'real: classOne is at the ceiling its ledger declares, so a row that leaves lowers it',
      real.counts.classOne === realLedger.classOneCeiling,
      `${JSON.stringify(real.counts)} against ${realLedger.classOneCeiling}`
    )
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-abi-foreign-types --self-test: ${cases} case(s), ${failures.length} failure(s)`)
  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL ${f}`)
    process.exit(1)
  }
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard in this repository guarded this way is a silent no-op, and finding 1 of
// `WAVE-2-2026-10-31-the-carry.md` is the measurement: 33 of them printed nothing and exited 0.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
