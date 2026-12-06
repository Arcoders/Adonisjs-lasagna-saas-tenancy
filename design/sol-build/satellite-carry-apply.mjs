#!/usr/bin/env node
/**
 * Wave 10's carry, as the one step that writes a landing file and the ledger row a gate holds.
 *
 * ## WHY THERE IS A THIRD APPLY TOOL, MEASURED RATHER THAN ASSUMED
 *
 * `design/sol-build/carry-apply.mjs` carried the kernel and `design/ai-rebuild/ai-carry-apply.mjs`
 * carried the AI satellite, and neither one reaches this subject. The shallow reason is that both
 * hardwire a package together with its census and ledger paths. The reason that matters is
 * underneath: the AI carry moved `packages/ai/<path>` to the SAME path, so its tool needed no
 * opinion about destinations, and the kernel's read its destinations off a hand-written `PLACEMENT`
 * table. This carry sends `packages/core/src/<path>` to another package AND to another path inside
 * it, which is why `DECISION-2026-12-06-satellite-layout.md` landed before any row moved.
 *
 * What this tool does NOT do is own that layout. The destination comes from `expectedDestination`
 * of `scripts/check-satellite-carried-diff.mjs`, imported, so the tool that writes a file and the
 * gate that judges where it went cannot disagree. A second derivation here would be the exact
 * defect the round of 2026-09-28 found in this bundle, a second weaker reader beside a tested one
 * the repository already ships, which is how a census stopped reproducing with every gate green.
 *
 * ## ONE ROW PER RUN, AND IT IS A REFUSAL RATHER THAN A DEFAULT
 *
 * `--row <frozen path>` is required and may be repeated. There is no `--all`, and the reason is this
 * repository's own history: the kernel's carry landed 279 files in one commit and its gate landed
 * two commits later, and in between a carried security guard was rewritten so that
 * `isSafeIdentifier` accepted any string with every gate green. A batch of 62 rows is a diff nobody
 * reads. One row is a diff somebody does.
 *
 * ## WHAT IT WRITES, AND WHAT IT REFUSES TO WRITE
 *
 * It takes the frozen body from `git show e861abd:packages/core/<path>` as BYTES and never from a
 * working tree, because the frozen checkout carries untracked files. It writes those bytes at the
 * derived destination, rewrites each relative specifier whose target is a departing row of the same
 * package, and emits a `carried` row with the pairs it made.
 *
 * It refuses, writing nothing, when:
 *
 *   - the destination already exists, so a hand's rewrite survives a re-run;
 *   - a relative specifier resolves to anything but a departing row of the same package. That is
 *     the half this tool cannot derive and says so: a frozen reach into the kernel's internals has
 *     to become a call on one of sol's published entries, and WHICH entry is a decision per
 *     declaration rather than a function of a path. The gate's `kernel-api` reason exists for it,
 *     and a row needing it is a hand's row with a reason from the closed vocabulary;
 *   - its own reversal does not reproduce the frozen blob. This is the one that makes the row worth
 *     something: the tool runs `reverse` from the gate over what it just wrote and demands
 *     `frozenBlob` back before recording anything, so it cannot emit a row rule 1 would reject. It
 *     also catches the one weakness of the pair shape below.
 *
 * ## THE PAIR IS THE QUOTED SPECIFIER, AND THE SELF-CHECK IS WHY THAT IS SAFE
 *
 * `check-satellite-carried-diff.mjs` reverses a pair by `split(to).join(from)`, so a pair's NEW text
 * has to be unique enough in the landed body that replacing every occurrence restores the frozen
 * one. `ai-carry-apply.mjs` recorded the WHOLE STATEMENT for that reason. Here the pair is the
 * specifier with its quotes, which is shorter and reads better in a diff, and the risk is real
 * rather than theoretical.
 *
 * WHICH DIRECTION IS DANGEROUS WAS MEASURED HERE AND IT IS NOT THE ONE A READER EXPECTS. The
 * self-test case for it was written first as "a frozen path also written as a string", which passed:
 * the OLD text appearing twice is harmless, because the reversal never looks for the old text. What
 * bites is the NEW text already sitting in the body, so that the reversal rewrites a string literal
 * the apply never touched. What makes it safe is not the pair shape, it is the self-check: such a
 * row fails its own reversal here and is refused, so the weakness is a refusal at apply time and
 * never a false `frozenBlob` at review time. Both directions now carry a case.
 *
 * ## TWO THINGS IT DELIBERATELY DOES NOT DECIDE, NAMED SO THEY ARE NOT RE-DISCOVERED
 *
 * **MFT-07's named export beside a default binding.** 43 of the 62 frozen bodies carry a default
 * binding, measured over the whole departs set with three predicates that agree, and `export *`
 * does not re-export one, so a module a BARREL publishes needs a named export added. This tool
 * does not add it, it NOTES it, and what the note is for changed on 2026-12-06 without the code
 * changing. The user decided that day that rule 4 of the gate gains a clause rather than the
 * verdict vocabulary gaining a word, in the kernel's own shape: a `namedExport` held as the exact
 * tail of the landed body, which is what `CARRY-MANIFEST.md` has promised for the kernel since the
 * user's decision of 2026-09-25. It is not implemented, because the class is still empty, and the
 * `./commands` entry of the same day is not what fills it: a module entry is exempt from rules 1 to
 * 4 of `scripts/check-barrel-covers-modules.mjs`, that scan judges none of these three packages
 * anyway for want of an `entry-directories.json`, and ace reaches a command through `commands.json`
 * and its default binding rather than through a star. So the note stays a note until a satellite
 * barrel publishes one of these modules, and the commit that does it appends and records.
 *
 * **AND THE DEFAULT BINDING HAS A SECOND DIRECTION, WHICH THIS DOCBLOCK ONLY HAD HALF OF.** The
 * paragraph above is the EXPORT side, whether a barrel publishing a module needs a named export
 * beside its default. The IMPORT side is what actually stopped rows from carrying, and it was
 * measured on 2026-12-06: four pending rows import a landed service by DEFAULT, and the
 * reimplementations of 2026-11-11 had dropped the default binding from all three of those services
 * while their ledger censuses read `dropped: []`, because rule 7 of the gate filtered the name out
 * of the frozen declarations. The three services declare it again, their censuses record it, and
 * rule 5 now judges that one name against the row's own landed module. What is left for a hand is
 * that THIS TOOL does not read a target's exports: it rewrites a specifier and never asks whether
 * what sits at the other end still declares what the frozen body imports. A row that gets that
 * wrong is caught by `npm run typecheck` and not here, which is a real control and a later one.
 *
 * **A `rewritten` row.** The verdict vocabulary's other three words are a hand's: `rewritten` needs
 * a reason from a closed list, `reimplemented` needs a name census, and `pending` claims nothing.
 * This tool emits `carried` or it refuses. A row that needs a hand gets the frozen body and the
 * specifier pairs from a `--dry` run and the hand records what it adds on top. Measured on
 * 2026-12-06, TEN of the 62 can never be `carried` whatever their specifiers do: their prose carries
 * an em dash, an en dash or an arrow, which the house voice forbids, so each one owes a
 * `docblock-rewrite` and therefore a hand.
 *
 * ## WHAT NEEDED NO CODE HERE, BECAUSE IT WAS MEASURED FIRST
 *
 * Of the 62 frozen bodies, none carries a CRLF line ending and none carries a NUL byte. So there is
 * no reason for the latin-1 round trip `ai-carry-apply.mjs` needs for the six AI files that carry a
 * raw NUL, and the bytes go from git to disk as a Buffer with no decode in between, which is what
 * `CLAUDE.md`'s rule about `'rb'`/`'wb'` asks for and what its 2026-12-06 correction adds: a round
 * trip through `split('\n')` is CRLF-preserving by construction, so there is no round trip here.
 *
 * Run:        node design/sol-build/satellite-carry-apply.mjs --corpus <dir at e861abd> --row <path>
 * Dry:        ... --row <path> --dry
 * Self-test:  node design/sol-build/satellite-carry-apply.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { blobId, relativeSpecifier, rewriteSpecifiers } from './carry-apply.mjs'
import { declaredNames } from './carry-readers.mjs'
import {
  expectedDestination,
  readDeparts,
  reverse,
  specifierOnly,
} from '../../scripts/check-satellite-carried-diff.mjs'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(import.meta.dirname, '..', '..')
const MANIFEST = 'design/sol-build/CARRY-MANIFEST.md'
const LEDGER = 'design/sol-build/satellite-carry-ledger.json'
const FROZEN_COMMIT = 'e861abd'
const FROZEN_PACKAGE = 'packages/core'

/** Every tracked file of the frozen package, as a path relative to it. */
export function frozenTree(corpusDir) {
  const out = execFileSync(
    'git',
    ['-C', corpusDir, 'ls-tree', '-r', '--name-only', FROZEN_COMMIT, `${FROZEN_PACKAGE}/`],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
  const tree = new Set()
  for (const line of out.split('\n')) {
    if (!line.startsWith(`${FROZEN_PACKAGE}/`)) continue
    tree.add(line.slice(FROZEN_PACKAGE.length + 1))
  }
  return tree
}

/** The frozen body of one path, as BYTES. */
export function frozenBody(corpusDir, path) {
  return execFileSync(
    'git',
    ['-C', corpusDir, 'show', `${FROZEN_COMMIT}:${FROZEN_PACKAGE}/${path}`],
    { maxBuffer: 64 * 1024 * 1024 }
  )
}

/**
 * The name a default binding also needs beside it, or null when there is no default binding.
 *
 * The three spellings are the ones `carry-apply.mjs` already names, and each candidate is
 * INTERSECTED with `declaredNames` so this reader cannot report a name the file does not declare: a
 * note that invents a name is worse than a note that says `(anonymous)`. An anonymous default is
 * reported as such rather than crashing, because the barrel question is the same either way and the
 * missing name is the landing commit's problem rather than this reader's.
 */
export function defaultBindingOf(source) {
  if (!/(^|\n)export default /.test(source)) return null
  const declared = new Set(declaredNames(source))
  const spellings = [
    /(?:^|\n)export default (?:abstract )?class ([A-Za-z_$][\w$]*)/,
    /(?:^|\n)export default (?:async )?function\s*\*?\s*([A-Za-z_$][\w$]*)/,
    /(?:^|\n)export default ([A-Za-z_$][\w$]*)\s*;?\s*(?:\n|$)/,
  ]
  for (const re of spellings) {
    const name = re.exec(source)?.[1]
    if (name && declared.has(name)) return name
  }
  return '(anonymous)'
}

/**
 * One row's landing, derived and self-checked. Returns either `{ ok: false, why }` or the body to
 * write with the row to record.
 *
 * `tree` is the frozen package's file set, `departs` the manifest's path-to-package map, `exists`
 * whether a repository-relative path is on disk, and `bodyOf` the frozen bytes of a frozen path.
 */
export function planRow(path, { departs, tree, exists, bodyOf }) {
  const pkg = departs[path]
  if (!pkg) return { ok: false, why: `${path} is not a departing row of the manifest` }

  const to = expectedDestination(path, pkg, departs)
  if (exists(to)) return { ok: false, why: `${path} lands at ${to}, which already exists, so a hand's work is not overwritten` }

  const frozen = bodyOf(path)
  const frozenId = blobId(frozen)
  const source = frozen.toString('utf8')
  const inPackage = to.slice(`packages/${pkg}/`.length)

  const mapTo = (target) => {
    if (departs[target] !== pkg) return null
    return expectedDestination(target, pkg, departs).slice(`packages/${pkg}/`.length)
  }
  const rewrite = rewriteSpecifiers({ source, frozenPath: path, newPath: inPackage, tree, mapTo })
  if (rewrite.unmapped.length > 0) {
    const named = rewrite.unmapped
      .map((u) => `${u.spec} (${u.target ? `the frozen ${u.target}` : 'nothing in the frozen tree'})`)
      .join(', ')
    return {
      ok: false,
      why:
        `${path} reaches ${named}, which this tool cannot derive: a specifier that does not name a departing row of ` +
        `${pkg} has to become a call on one of sol's published entries, and which entry is a decision per declaration. ` +
        `That is the gate's \`kernel-api\` reason, so this row is a hand's with a reason from the vocabulary`,
    }
  }

  // The pair is the quoted specifier, and the quote is taken from the source rather than assumed, so
  // a double-quoted specifier is reversed by its own text.
  const quoteOf = (spec) => (source.includes(`"${spec}"`) && !source.includes(`'${spec}'`) ? '"' : "'")
  const rewrites = rewrite.edits.map(([from, into]) => {
    const q = quoteOf(from)
    return [`${q}${from}${q}`, `${q}${into}${q}`]
  })

  const landed = rewrite.body
  const got = blobId(Buffer.from(reverse(landed, rewrites), 'utf8'))
  if (got !== frozenId)
    return {
      ok: false,
      why:
        `${path} does not reverse to its own frozen blob: the pairs this tool made reverse to ${got} and the frozen ` +
        `body is ${frozenId}. A pair's new text is not unique enough in the landed body, which is the one weakness of ` +
        `recording the quoted specifier rather than the whole statement, and it is a refusal here rather than a false ` +
        `row at review time`,
    }
  if (!specifierOnly(rewrites))
    return {
      ok: false,
      why: `${path} produced a rewrite that reaches outside a string literal, which no specifier rewrite can do, so this tool will not call it carried`,
    }

  return {
    ok: true,
    to,
    body: Buffer.from(landed, 'utf8'),
    row: { to, frozenBlob: frozenId, verdict: 'carried', rewrites },
    note: defaultBindingOf(source),
  }
}

/** The ledger, written back in the one shape it already has: `_` first, then every row sorted. */
export function serialiseLedger(ledger) {
  const out = {}
  if (ledger._) out._ = ledger._
  for (const key of Object.keys(ledger).filter((k) => k !== '_').sort()) out[key] = ledger[key]
  return Buffer.from(`${JSON.stringify(out, null, 2)}\n`, 'utf8')
}

function corpusFrom(argv, env = process.env) {
  const i = argv.indexOf('--corpus')
  if (i >= 0 && argv[i + 1]) return argv[i + 1]
  return env.SOL_FROZEN_CORPUS ?? null
}

function rowsFrom(argv) {
  const rows = []
  for (let i = 0; i < argv.length; i++) if (argv[i] === '--row' && argv[i + 1]) rows.push(argv[i + 1])
  return rows
}

function main(argv) {
  const dry = argv.includes('--dry')
  const corpusDir = corpusFrom(argv)
  const rows = rowsFrom(argv)
  if (!corpusDir) {
    console.error(
      'satellite-carry-apply: no --corpus and no SOL_FROZEN_CORPUS. The frozen bodies live outside this repository and there is nothing to carry without them.'
    )
    process.exit(2)
  }
  if (rows.length === 0) {
    console.error(
      'satellite-carry-apply: no --row. This tool applies the rows it is named, one commit at a time, and has no --all: a batch of 62 rows is a diff nobody reads.'
    )
    process.exit(2)
  }

  const departs = readDeparts(readFileSync(join(ROOT, MANIFEST), 'utf8'))
  const tree = frozenTree(corpusDir)
  const ledger = JSON.parse(readFileSync(join(ROOT, LEDGER), 'utf8'))
  const plan = {
    departs,
    tree,
    exists: (p) => existsSync(join(ROOT, p)),
    bodyOf: (p) => frozenBody(corpusDir, p),
  }

  let applied = 0
  let refused = 0
  for (const path of rows) {
    const result = planRow(path, plan)
    if (!result.ok) {
      console.error(`REFUSED  ${result.why}`)
      refused += 1
      continue
    }
    const before = ledger[path]?.verdict
    if (before !== 'pending') {
      console.error(`REFUSED  ${path} is already ${before ?? 'absent from the ledger'}, and a row leaves pending once`)
      refused += 1
      continue
    }
    console.log(
      `${dry ? 'would apply' : 'applied'}  ${path} to ${result.to}, carried, ${result.row.rewrites.length} specifier pair(s)`
    )
    for (const [from, into] of result.row.rewrites) console.log(`    ${from} to ${into}`)
    if (result.note)
      console.log(
        `    note: the frozen body exports ${result.note} as a default binding. A BARREL entry owning this module's directory would need a named export beside it, since export * re-exports no default; a module entry such as ./commands would not, because ace imports the default through commands.json. Rule 4 gains the clause that admits the append when the first such row lands, by the user's decision of 2026-12-06, and this tool still never appends.`
      )
    // The in-memory ledger moves whether or not this run writes, so the ceiling the summary names is
    // the one a reader has to put in the gate rather than the one already there. The first version
    // counted before the apply and told a `--dry` reader to lower 55 to 55.
    ledger[path] = result.row
    applied += 1
    if (dry) continue
    mkdirSync(join(ROOT, dirname(result.to)), { recursive: true })
    writeFileSync(join(ROOT, result.to), result.body)
  }

  if (!dry && applied > 0) writeFileSync(join(ROOT, LEDGER), serialiseLedger(ledger))
  const pending = Object.values(ledger).filter((r) => r?.verdict === 'pending').length
  console.log(
    `satellite-carry-apply: ${applied} row(s) ${dry ? 'planned' : 'applied'}, ${refused} refused, ${pending} still pending. Lower PENDING_CEILING in the gate to ${pending} in the same diff.`
  )
  process.exit(refused > 0 ? 1 : 0)
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (label, ok) => {
    cases++
    if (!ok) failures++
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}`)
  }

  const FROZEN = "import { A } from '../quota_service.js'\nexport const a = 1\n"
  const departs = {
    'src/services/quota/plan_storage.ts': 'quotas',
    'src/services/quota/keys.ts': 'quotas',
    'src/services/quota_service.ts': 'quotas',
    'src/rollup.ts': 'metrics',
  }
  const tree = new Set([
    'src/services/quota/plan_storage.ts',
    'src/services/quota/keys.ts',
    'src/services/quota_service.ts',
    'src/rollup.ts',
    'src/tenancy.ts',
  ])
  const base = {
    departs,
    tree,
    exists: () => false,
    bodyOf: () => Buffer.from(FROZEN, 'utf8'),
  }
  const plan = (path, over = {}) => planRow(path, { ...base, ...over })

  // The derivation, and the row it produces.
  const spec = plan('src/services/quota/plan_storage.ts')
  say('a row whose specifier names a departing sibling of the same package is carried', spec.ok && spec.row.verdict === 'carried')
  say(
    'and the destination is the LAYOUT\'s rather than this tool\'s, so the two cannot disagree',
    spec.ok && spec.to === 'packages/quotas/src/plan_storage.ts'
  )
  say(
    'the pair is the QUOTED specifier, so blanking the strings leaves both sides equal',
    spec.ok && spec.row.rewrites.length === 1 && specifierOnly(spec.row.rewrites)
  )
  say(
    'the pair reaches the sibling at its own derived destination and not at its frozen one',
    spec.ok && spec.row.rewrites[0][1] === "'./quota_service.js'"
  )
  say(
    'the row reverses to the frozen blob, which this tool checks before recording anything',
    spec.ok && blobId(Buffer.from(reverse(spec.body.toString('utf8'), spec.row.rewrites), 'utf8')) === blobId(Buffer.from(FROZEN, 'utf8'))
  )
  say(
    'a specifier the layout leaves ALREADY CORRECT produces no pair, which flattening a group makes the common case rather than the exception',
    (() => {
      const r = plan('src/services/quota/plan_storage.ts', {
        bodyOf: () => Buffer.from("import { A } from './keys.js'\nexport const a = 1\n", 'utf8'),
      })
      return r.ok && r.row.rewrites.length === 0 && r.body.toString('utf8').includes("from './keys.js'")
    })()
  )

  // A body with nothing to rewrite, which is the first row of this wave.
  const flat = plan('src/rollup.ts', { bodyOf: () => Buffer.from("import { DateTime } from 'luxon'\nexport const a = 1\n", 'utf8') })
  say('a body with no relative specifier is carried with ZERO pairs', flat.ok && flat.row.rewrites.length === 0)
  say(
    'and its reversal is the identity, so rule 1 holds the landed bytes against the frozen blob directly',
    flat.ok && flat.row.frozenBlob === blobId(flat.body)
  )
  say('a bare specifier is left alone: luxon is not a relative path', flat.ok && flat.body.toString('utf8').includes("from 'luxon'"))

  // The refusals, each one watched.
  say(
    'a path the manifest does not send away is refused',
    !plan('src/tenancy.ts').ok && plan('src/tenancy.ts').why.includes('not a departing row')
  )
  say(
    'a destination already on disk is refused, so a re-run cannot overwrite a hand',
    (() => {
      const r = plan('src/rollup.ts', { exists: () => true })
      return !r.ok && r.why.includes('already exists')
    })()
  )
  say(
    'a specifier reaching sol rather than a departing sibling is refused and names the kernel-api reason',
    (() => {
      const r = plan('src/services/quota/plan_storage.ts', {
        bodyOf: () => Buffer.from("import { tenancy } from '../../tenancy.js'\nexport const a = 1\n", 'utf8'),
      })
      return !r.ok && r.why.includes('kernel-api') && r.why.includes('src/tenancy.ts')
    })()
  )
  say(
    'a specifier resolving to nothing in the frozen tree is refused too, rather than kept as written',
    (() => {
      const r = plan('src/services/quota/plan_storage.ts', {
        bodyOf: () => Buffer.from("import { x } from './gone.js'\nexport const a = 1\n", 'utf8'),
      })
      return !r.ok && r.why.includes('nothing in the frozen tree')
    })()
  )
  say(
    'a specifier departing to ANOTHER package is refused, because the pair would reach outside this package',
    (() => {
      const r = plan('src/services/quota/plan_storage.ts', {
        departs: { ...departs, 'src/services/quota_service.ts': 'compliance' },
      })
      return !r.ok && r.why.includes('kernel-api')
    })()
  )
  say(
    'the NEW specifier text already present as a string is caught by the self-check, which is the direction that bites and not the one a reader expects',
    (() => {
      // The reversal replaces every occurrence of the pair's NEW text, so what is dangerous is the
      // new text appearing twice in the LANDED body and not the old text appearing twice in the
      // frozen one. This fixture was written the other way round first and passed, which is how the
      // direction got measured rather than assumed.
      const body = "import { A } from '../quota_service.js'\nexport const p = './quota_service.js'\n"
      const r = plan('src/services/quota/plan_storage.ts', { bodyOf: () => Buffer.from(body, 'utf8') })
      return !r.ok && r.why.includes('does not reverse to its own frozen blob')
    })()
  )
  say(
    'and the OLD specifier text appearing as a string is harmless, because the reversal never looks for it',
    (() => {
      const body = "import { A } from '../quota_service.js'\nexport const p = '../quota_service.js'\n"
      const r = plan('src/services/quota/plan_storage.ts', { bodyOf: () => Buffer.from(body, 'utf8') })
      return r.ok && r.row.rewrites.length === 1
    })()
  )

  // The default binding is noted and never applied.
  say(
    'a default binding is NOTED by name and the body is not edited for it',
    (() => {
      const body = "export default class TenantMetric {}\n"
      const r = plan('src/rollup.ts', { bodyOf: () => Buffer.from(body, 'utf8') })
      return r.ok && r.note === 'TenantMetric' && r.body.toString('utf8') === body
    })()
  )
  say(
    'an anonymous default is noted as anonymous rather than crashing',
    defaultBindingOf('export default { a: 1 }\n') === '(anonymous)'
  )
  say('a body with no default binding carries no note', defaultBindingOf("export const a = 1\n") === null)

  // The ledger shape.
  say(
    'the ledger serialises with `_` first and every row sorted, which is the shape it already has',
    (() => {
      const text = serialiseLedger({ 'src/b.ts': { verdict: 'pending' }, _: ['header'], 'src/a.ts': { verdict: 'pending' } }).toString('utf8')
      return text.startsWith('{\n  "_"') && text.indexOf('"src/a.ts"') < text.indexOf('"src/b.ts"') && text.endsWith('}\n')
    })()
  )
  say(
    'and it round-trips the real ledger byte for byte, so applying a row is the only change in that diff',
    serialiseLedger(JSON.parse(readFileSync(join(ROOT, LEDGER), 'utf8'))).equals(readFileSync(join(ROOT, LEDGER)))
  )
  say(
    'the real manifest still sends away the row this tool was written for, read through the gate\'s own reader',
    readDeparts(readFileSync(join(ROOT, MANIFEST), 'utf8'))['src/rollup.ts'] === 'metrics'
  )

  console.log(`satellite-carry-apply --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)
  main(process.argv.slice(2))
}
