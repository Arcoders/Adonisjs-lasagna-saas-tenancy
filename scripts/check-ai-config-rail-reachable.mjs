#!/usr/bin/env node
// check-ai-config-rail-reachable: configured is not consumed, measured on the import graph.
//
// D3-I7 (X7), clause (a): "A build scan walks the import graph from the declared entry points, so
// a validated config block whose only module nothing reaches is either wired or refused at boot
// by name."
//
// WHAT THE DEFECT IS. `config.ai.documents` was validated in full by `validate_config.ts`, five
// keys and four money bounds, each with an argument about why it matters. The rail it configures,
// `extraction/document_paginate.ts`, is imported by nothing in the package. So a host could write
// a paginator, declare page and character bounds, boot clean, and send a multi-page document that
// was never paginated, past every bound in the block. VALIDATION IS NOT CONSUMPTION, and a block
// validated this carefully was the stronger advertisement, because the care is what persuades a
// reader it works. The per-key walk had no spec anywhere in the suite either.
//
// WHY IT IS AN IMPORT-GRAPH SCAN AND NOT AN IDENTIFIER SCAN, which is the correction the design
// records about its own first version: a rule asking whether any module mentions the block was
// GREEN on the very file it was written for, since `resolveDocumentSettings` reads it at
// `document_paginate.ts` itself. Reachability was the question. A module that reads a config block
// perfectly and that nothing imports is the defect.
//
// TWO ROOT SETS, AND THE SECOND IS NOT OPTIONAL. The published `exports` map is one. The other is
// `src/boot/commands.json`, because seven modules in this package are reached only by that
// manifest: an ace command is DATA pointing at a file, not an import edge. Walking from `exports`
// alone reports all seven as orphans, and a guard whose finding is seven false positives and one
// real one gets an allow-list and then gets silenced. Reading the manifest also means a row
// pointing at a file that does not exist is red here, which is the exact defect D4 found by hand:
// every ace command this package publishes failed to load, because `filePath` resolves against
// `src/boot/` and six rows carried a bare filename.
//
// WHAT IS LEFT OVER IS DECLARED, with a reason each. Two modules are read by the TOOLING rather
// than by the package: `module_graph.ts` carries wave 1's boundary rules and
// `no_silent_ai_guard_allowlist.ts` carries a guard's allow-list, and both are imported by specs
// and scripts, which are not roots. A module with no row and no reason is the finding.
//
// Pure auditors exported for a focused unit test; the runner reads the real files via git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname, posix } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const PKG = 'packages/ai'
const SRC = `${PKG}/src`
const MANIFEST = `${SRC}/boot/commands.json`
const VALIDATOR = `${SRC}/config/validate_config.ts`

/**
 * Every config block whose consumption this rule is about, and what became of it.
 *
 * `wired` means a module the walk has to reach. `refused-at-boot` means the opposite: the rail
 * must NOT be reached and the validator must refuse the block BY NAME, so a host cannot set it and
 * believe it works. A row is how the table forces the choice `06-extraction.md` section 8 put to
 * the user rather than making it.
 *
 * ## THE THIRD STATUS, AND K1 IS WHY IT EXISTS
 *
 * `conformance-only` is a rail reached from the published `./testing` entry and from NO other
 * root, with the block still refused at boot. That is a real state and this gate could not say it.
 * `12-conformance-and-guards.md`'s K1 repoints the conformance harness at `paginateDocument`,
 * because the harness held a weaker copy of `admitReturnedPages`'s rules: it checked page shapes
 * and had no opinion at all about characters, so a paginator returning one page of four megabytes
 * of text passed conformance. `./testing` IS a declared entry point, so the walk reached the rail
 * and rule 2 fired with the right message for the wrong conclusion, "the rail is wired, so change
 * the row to `wired` and take the refusal out of the validator". Taking the refusal out would let
 * a host configure document bounds that nothing on a request path enforces, which is the defect
 * X7 closed.
 *
 * K1's own fix order anticipated the collision and named two ways out, "either the wire-or-refuse
 * decision lands first, or the scan must carve `src/testing/index.ts` out of its entry-point set",
 * and it judged the first cheaper because it needs no carve-out. **The decision landed as REFUSE,
 * and in that branch the carve-out is not avoidable, it is mandatory**: a refused block whose rail
 * the harness calls is exactly the state neither of the two statuses could express. So the row is
 * a third status rather than a carve-out, which is the difference between declaring the fact and
 * hiding it, and it is held in BOTH directions: the rail must be reached from the full root set
 * and must NOT be reached without the testing entry, so a wire added on a request path is red and
 * a harness that stops calling production is red too.
 *
 * The table is small on purpose. It is not an inventory of the forty-odd config keys; it is the
 * blocks whose whole behaviour lives behind one module, which is the shape that can go orphaned
 * without anything noticing.
 */
export const CONFIG_RAILS = Object.freeze([
  Object.freeze({
    block: 'config.ai.documents',
    rail: `${SRC}/extraction/document_paginate.ts`,
    // `conformance-only` since K1 (D12-I1): the conformance harness is this rail's ONLY caller, so
    // the module is reached from `./testing` and from nothing else, and the boot refusal stays.
    status: 'conformance-only',
    // The entry whose reach is admitted. Named rather than inferred, so the day a second entry
    // reaches the rail this row is red rather than widened by accident.
    reachedOnlyFrom: `${SRC}/testing/index.ts`,
    // The refusal's own words, held so that softening it to a warning is red here.
    refusalNames: 'config.ai.documents is declared and this satellite consumes it NOWHERE',
  }),
  Object.freeze({
    block: 'config.ai.extract.resolveReference',
    rail: `${SRC}/extraction/reference_gate.ts`,
    status: 'wired',
  }),
  Object.freeze({
    block: 'config.ai.vision',
    rail: `${SRC}/images/image_prepare.ts`,
    status: 'wired',
  }),
])

/**
 * Modules no root reaches by an import edge, each with what DOES read it.
 *
 * Only two, and both are read by the tooling rather than by the package: a spec and a script are
 * not entry points and must not be made into roots, because then a module reached only by its own
 * test would read as wired.
 */
export const READ_BY_TOOLING = Object.freeze({
  [`${SRC}/module_graph.ts`]:
    "wave 1's module boundary rules, as data. Read by `ai_module_layering.spec.ts` and " +
    '`check-rename-only.mjs`; nothing in the request path imports it, and a rail deletes its row ' +
    'here in the commit that repairs it.',
  [`${SRC}/guards/no_silent_ai_guard_allowlist.ts`]:
    "the allow-list for `no_silent_ai_guard.spec.ts`'s census of guard ids with no emit site. A " +
    'guard’s own allow-list has no business being imported by production code.',
  [`${SRC}/config/config_consumers.ts`]:
    "B7 (D10-I7)'s classification of who reads each config field. Read by " +
    '`check-ai-config-consumers.mjs` and by ' +
    '`ai_companion_bounds_have_consumers.spec.ts`, and by nothing on a request path, which is ' +
    'correct rather than regrettable: what the table buys is a `Record` over the generated ' +
    '`AI_CONFIG_FIELDS`, so a config field nobody classified does not COMPILE, and importing it ' +
    'from a runtime module would add an edge for a value no request has any use for. THE IRONY IS ' +
    'WORTH THE SENTENCE, because this rule caught it: the module whose whole subject is "does ' +
    'anything read this" is itself a module nothing reaches, which is clause (a) exactly. The ' +
    'answer is the one clause (a) admits, that the reader is the tooling, and this row is where it ' +
    'has to be written down instead of assumed.',
})

/** Relative specifiers, static and dynamic. `import type` counts: it is still a declared edge. */
const SPECIFIER = /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g

/** Blank comments, so a path inside one is prose rather than an edge. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * Resolve one relative specifier against the tracked set.
 *
 * Four candidates, because this package writes `./x.js` for `x.ts` under NodeNext and also has
 * directory entries. A specifier that resolves to nothing is NOT an error here: it may be a
 * `.json` import or a path outside `src`, and refusing over one would make the rule report edges
 * rather than reachability. Rule 1 is what refuses an unresolvable ROOT, where it means something.
 */
export function resolveSpecifier(fromFile, specifier, tracked) {
  const base = posix.normalize(posix.join(posix.dirname(fromFile), specifier))
  const candidates = [
    base.replace(/\.js$/, '.ts'),
    `${base}.ts`,
    `${base}/index.ts`,
    base.replace(/\.js$/, '/index.ts'),
  ]
  return candidates.find((candidate) => tracked.includes(candidate))
}

/**
 * Walk from `roots` over `files`, returning what was reached.
 *
 * `files` is a `{ path, source }` list and `roots` a list of tracked paths. The walk is a
 * work list with a seen set, so a cycle terminates: the honesty bound of `06-extraction.md`
 * doubted that a general walk over a package this size would, and the answer is that it does
 * because reachability is a set and not a path.
 */
export function reachableFrom(roots, files) {
  const tracked = files.map((file) => file.path.replace(/\\/g, '/'))
  const sources = new Map(files.map((file) => [file.path.replace(/\\/g, '/'), file.source]))
  const seen = new Set()
  const queue = [...roots]
  while (queue.length > 0) {
    const file = queue.pop()
    if (file === undefined || seen.has(file) || !sources.has(file)) continue
    seen.add(file)
    for (const hit of stripComments(sources.get(file)).matchAll(SPECIFIER)) {
      const target = resolveSpecifier(file, hit[1], tracked)
      if (target !== undefined && !seen.has(target)) queue.push(target)
    }
  }
  return seen
}

/**
 * What the roots reach with ONE root left out. The second direction of `conformance-only`.
 *
 * It re-walks rather than subtracting, because reachability is not subtractive: a module the
 * testing entry reaches may also be reached from three other entries, and removing the entry from
 * a finished set would report every one of them as conformance-only.
 */
export function reachedWithout(excluded, roots, files, tracked) {
  return reachableFrom(
    roots.filter((root) => root !== excluded && tracked.includes(root)),
    files
  )
}

/**
 * The roots: the published entries, and every module an ace command row points at.
 *
 * AN ENTRY WHOSE TARGET IS NOT A MODULE IS NOT A ROOT, and it is COUNTED rather than skipped, which
 * is the widening of 2026-12-10. The release pass published `"./package.json": "./package.json"` in
 * all five manifests, because `require.resolve('<dep>/package.json')` throws
 * ERR_PACKAGE_PATH_NOT_EXPORTED without it. This walk's subject is the MODULE graph, so it rewrote
 * that target to a `.ts` path that does not exist and rule 1 reported a published entry pointing at
 * nothing, on an entry that is correct. A JSON entry reaches no module, so it cannot be a root; what
 * it must not become is a silent skip, because then a published entry whose target really is missing
 * could hide in the same branch. The predicate is the target's own extension and never a list of
 * names, and the closing line prints how many entries were set aside.
 */
export function rootsOf(exportsMap, manifest) {
  const problems = []
  const roots = []
  const notModules = []

  const entries = Object.entries(exportsMap ?? {})
  if (entries.length === 0) {
    problems.push(
      'rule 1, the package exports map is empty, so the walk has no roots and every module in ' +
        'the package would read as an orphan. The subject moved.'
    )
  }
  for (const [key, target] of entries) {
    const text = String(target)
    if (!text.endsWith('.js')) {
      notModules.push(`${key} -> ${text}`)
      continue
    }
    roots.push(text.replace('./build/', `${PKG}/`).replace(/\.js$/, '.ts'))
  }

  const commands = manifest?.commands ?? []
  if (commands.length === 0) {
    problems.push(
      'rule 1, `commands.json` declares no command, so the seven modules only it reaches would ' +
        'read as orphans. If the package stopped publishing commands, this half of the rule goes.'
    )
  }
  for (const command of commands) {
    const declared = command?.filePath
    if (typeof declared !== 'string' || declared.length === 0) {
      problems.push(
        `rule 1, the ace command \`${String(command?.commandName)}\` declares no \`filePath\`, so ` +
          'nothing can say which module it loads. That is the shape D4 found by hand: a manifest ' +
          'is data no spec opens, and six rows carried a bare filename against a loader that ' +
          'resolves from `src/boot/`, so every command this package publishes failed to load.'
      )
      continue
    }
    const base = posix.normalize(posix.join(`${SRC}/boot`, declared))
    roots.push(base.replace(/\.js$/, '.ts'))
  }
  return { roots, problems, notModules }
}

/** The four rules over one corpus. */
export function auditConfigRails(input) {
  const { files, exportsMap, manifest, rails = CONFIG_RAILS, tooling = READ_BY_TOOLING } = input
  const problems = []
  const tracked = files.map((file) => file.path.replace(/\\/g, '/'))

  // Rule 1: the roots resolve.
  const { roots, problems: rootProblems } = rootsOf(exportsMap, manifest)
  problems.push(...rootProblems)
  for (const root of roots) {
    if (!tracked.includes(root)) {
      problems.push(
        `rule 1, the root \`${root}\` is not a tracked file, so whatever it reaches reads as ` +
          'unreachable. A published entry or an ace command row is pointing at nothing.'
      )
    }
  }

  const reached = reachableFrom(
    roots.filter((root) => tracked.includes(root)),
    files
  )

  // Rule 2: every declared rail is in the state its row claims.
  const validator = files.find((file) => file.path.replace(/\\/g, '/') === VALIDATOR)
  for (const rail of rails) {
    if (!tracked.includes(rail.rail)) {
      problems.push(
        `rule 2, \`${rail.block}\`'s rail \`${rail.rail}\` is not a tracked file. Either the ` +
          'module moved and this row moves with it, or it was deleted and the row goes.'
      )
      continue
    }
    if (rail.status === 'wired') {
      if (!reached.has(rail.rail)) {
        problems.push(
          `rule 2, \`${rail.block}\` is declared WIRED and no root reaches \`${rail.rail}\`. The ` +
            'block is validated and consumed by nothing, which is the defect this rule exists ' +
            'for: wire the rail, or refuse the block at boot by name and say so in its row.'
        )
      }
      continue
    }
    if (rail.status === 'conformance-only') {
      // BOTH DIRECTIONS, and the second is the one that keeps this from being a carve-out. The
      // rail has to be reached, because a harness that stopped calling production is K1's defect
      // coming back; and it has to be unreachable WITHOUT the conformance entry, because reaching
      // it from a request path means the block is enforced somewhere and the boot refusal is now
      // refusing something that works.
      if (!reached.has(rail.rail)) {
        problems.push(
          `rule 2, \`${rail.block}\` is declared CONFORMANCE-ONLY and no root reaches ` +
            `\`${rail.rail}\` at all. The conformance harness is this rail's one caller, so the ` +
            'harness has stopped calling production and is judging a host seam by a copy of its ' +
            'own, which is what K1 (D12-I1) deleted.'
        )
      } else if (reachedWithout(rail.reachedOnlyFrom, roots, files, tracked).has(rail.rail)) {
        problems.push(
          `rule 2, \`${rail.block}\` is declared CONFORMANCE-ONLY and a root other than ` +
            `\`${rail.reachedOnlyFrom}\` reaches \`${rail.rail}\`. That is good news and a red ` +
            'run on purpose: the rail is wired on a request path, so change the row to `wired` ' +
            "and take the refusal out of the validator, or the host's boot refuses a block that " +
            'now works.'
        )
      }
      // And the refusal half, which a conformance-only rail keeps in full: falls through.
    } else if (reached.has(rail.rail)) {
      problems.push(
        `rule 2, \`${rail.block}\` is declared REFUSED AT BOOT and a root now reaches ` +
          `\`${rail.rail}\`. That is good news and a red run on purpose: the rail is wired, so ` +
          "change the row to `wired` and take the refusal out of the validator, or the host's " +
          'boot refuses a block that now works.'
      )
      continue
    }
    if (validator === undefined) {
      problems.push(
        `rule 2, \`${VALIDATOR}\` is not in the scanned set, so the refusal half of ` +
          `\`${rail.block}\`'s row was checked by nothing.`
      )
      continue
    }
    if (!stripComments(validator.source).includes(rail.refusalNames)) {
      // THE FINDING NAMES THE VALIDATOR, and the mutant corpus is what insisted. This message
      // used to open with the config block and never mention a file, which reads fine to a
      // person and is unusable to a machine: `check-ai-mutants.mjs` rule 5 drops any finding
      // that does not name the planted file, so the positive control reported that this guard
      // had stopped catching the defect while the guard was working perfectly. That is the
      // fourth time in this bundle a correct rule has been unattributable, and the cost is
      // always the same: a reader cannot tell a guard that found nothing from one whose finding
      // was filtered.
      problems.push(
        `${VALIDATOR}: rule 2, \`${rail.block}\` is declared REFUSED AT BOOT and the validator ` +
          `does not refuse it by name: no message carries \`${rail.refusalNames}\`. An ` +
          'unconsumed block that boots clean is the advertisement, and the refusal is the whole ' +
          'of what replaced it.'
      )
    }
  }

  // Rule 3: nothing is unreached without a reason. A `conformance-only` rail IS reached, so it
  // needs no row here and gets none: the exemption is for the rails the walk cannot see.
  const railModules = new Set(
    rails.filter((r) => r.status === 'refused-at-boot').map((r) => r.rail)
  )
  for (const file of tracked) {
    if (reached.has(file) || railModules.has(file) || Object.hasOwn(tooling, file)) continue
    problems.push(
      `rule 3, \`${file}\` is reached by no published entry and no ace command, and no row says ` +
        'why. Either something should import it, or it is read by the tooling and belongs in ' +
        '`READ_BY_TOOLING` with the reason, or it is dead and goes. A module nothing reaches is ' +
        'the shape clause (a) is about, and it is how a whole config block came to be validated ' +
        'with care and consumed nowhere.'
    )
  }
  // And the other direction, so the list only shrinks.
  for (const [file, reason] of Object.entries(tooling)) {
    if (!tracked.includes(file)) {
      problems.push(`rule 3, \`READ_BY_TOOLING\` names \`${file}\`, which is not a tracked file.`)
      continue
    }
    if (reached.has(file)) {
      problems.push(
        `rule 3, \`${file}\` is declared as read by the tooling only and a root now reaches it. ` +
          `Delete the row: this list only shrinks. Its reason was: ${reason.slice(0, 80)}…`
      )
    }
  }

  // Rule 4, the anti-inert half.
  if (reached.size === 0) {
    problems.push(
      'rule 4, the walk reached nothing at all, so rules 2 and 3 are judging an empty set and ' +
        'this guard would report every rail unwired and every module orphaned, or nothing.'
    )
  }
  if (!rails.some((rail) => rail.status === 'wired')) {
    problems.push(
      'rule 4, no rail in the table is declared WIRED, so rule 2 only ever checks refusals and ' +
        'the direction that catches a rail going dark is unexercised.'
    )
  }
  for (const rail of rails) {
    if (rail.status !== 'conformance-only') continue
    if (typeof rail.reachedOnlyFrom !== 'string' || !tracked.includes(rail.reachedOnlyFrom)) {
      problems.push(
        `rule 4, \`${rail.block}\` is declared CONFORMANCE-ONLY and its ` +
          '`reachedOnlyFrom` names no tracked file, so the second direction of that status walked ' +
          'from the whole root set and could never fire.'
      )
    }
  }
  return problems
}

function readJson(relative) {
  return JSON.parse(readFileSync(join(repoRoot, relative), 'utf8'))
}

function run() {
  const paths = trackedFiles(repoRoot, {
    subject: 'ai src (D3-I7 clause a)',
    dirs: [SRC],
  })
  const files = paths
    .filter((rel) => rel.endsWith('.ts'))
    .map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditConfigRails({
    files,
    exportsMap: readJson(`${PKG}/package.json`).exports,
    manifest: readJson(MANIFEST),
  })

  if (problems.length > 0) {
    console.error(
      `check-ai-config-rail-reachable: ${problems.length} D3-I7 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const { roots, notModules } = rootsOf(readJson(`${PKG}/package.json`).exports, readJson(MANIFEST))
  const reached = reachableFrom(
    roots.filter((root) => files.some((file) => file.path === root)),
    files
  )
  console.log(
    `check-ai-config-rail-reachable: OK (${roots.length} root(s) over ${files.length} module(s), ` +
      `${reached.size} reached, ${CONFIG_RAILS.length} config rail(s) accounted for, ` +
      `${Object.keys(READ_BY_TOOLING).length} module(s) declared tooling-only` +
      // COUNTED rather than silently set aside: a published entry that is not a module cannot be a
      // root of a module walk, and naming them here is what keeps that branch from hiding an entry
      // whose target really is missing.
      `${notModules.length > 0 ? `, ${notModules.length} published entry(ies) not a module and not a root [${notModules.join(', ')}]` : ''}).`
  )
}

const file = (path, source = '') => ({ path, source })
const EXPORTS = { '.': './build/src/boot/index.js', './testing': './build/src/testing/index.js' }
const MANIFEST_OK = { commands: [{ commandName: 'x', filePath: '../cmd/x.js' }] }

/**
 * A corpus where the entry reaches the wired rails and only the conformance harness reaches the
 * refused one, which is this package's real shape in miniature.
 *
 * It had no `./testing` entry until CI first ran this suite, because the row for `documents` became
 * `conformance-only` and the corpus went on modelling the orphan it had been. Five cases were red
 * from that commit, and the status it introduced had no case at all in either direction.
 */
function corpus(extra = []) {
  return [
    file(
      `${SRC}/boot/index.ts`,
      "import './../extraction/reference_gate.js'\nimport '../config/validate_config.js'\n"
    ),
    file(`${SRC}/extraction/reference_gate.ts`, 'export const gate = 1\n'),
    file(`${SRC}/images/image_prepare.ts`, 'export const prep = 1\n'),
    file(`${SRC}/extraction/document_paginate.ts`, 'export const page = 1\n'),
    file(`${SRC}/cmd/x.ts`, "import '../images/image_prepare.js'\n"),
    file(`${SRC}/testing/index.ts`, "import '../extraction/document_paginate.js'\n"),
    file(
      VALIDATOR,
      "fail('[ai] config.ai.documents is declared and this satellite consumes it NOWHERE. x')\n"
    ),
    ...extra,
  ]
}

const RAILS = CONFIG_RAILS
/** The table as it stood before K1, so the `refused-at-boot` arm keeps a subject no real row gives it. */
const REFUSED_RAILS = RAILS.map((rail) =>
  rail.status === 'conformance-only' ? { ...rail, status: 'refused-at-boot' } : rail
)
/** The corpus with the harness taken off the rail, which is what `refused-at-boot` describes. */
const harnessLess = () =>
  corpus().map((f) =>
    f.path === `${SRC}/testing/index.ts` ? file(f.path, 'export const t = 1\n') : f
  )
const audit = (files, over = {}) =>
  auditConfigRails({ files, exportsMap: EXPORTS, manifest: MANIFEST_OK, tooling: {}, ...over })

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

  check('the clean corpus passes', audit(corpus()).length === 0)

  // Rule 1.
  check(
    'an empty exports map fails rather than orphaning the package',
    audit(corpus(), { exportsMap: {} }).some((p) => p.includes('exports map is empty'))
  )
  check(
    'a manifest with no commands fails',
    audit(corpus(), { manifest: { commands: [] } }).some((p) => p.includes('declares no command'))
  )
  // The widening of 2026-12-10, in BOTH directions, because the cheap repair here was a skip and a
  // skip would have hidden the case below it.
  check(
    'a published entry that is not a module is set aside rather than reported as pointing at nothing',
    rootsOf({ './package.json': './package.json' }, { commands: [{ commandName: 'x', filePath: './a.js' }] })
      .problems.every((p) => !p.includes('is not a tracked file')) &&
      rootsOf({ './package.json': './package.json' }, { commands: [{ commandName: 'x', filePath: './a.js' }] })
        .notModules.length === 1
  )
  check(
    'and a MODULE target that is missing is still reported, which is what the skip would have hidden',
    audit(corpus(), { exportsMap: { '.': './build/src/nowhere.js' } }).some((p) =>
      p.includes('is not a tracked file')
    )
  )
  check(
    "D4's DEFECT: a command row with no filePath fails",
    audit(corpus(), { manifest: { commands: [{ commandName: 'y' }] } }).some((p) =>
      p.includes('declares no `filePath`')
    )
  )
  check(
    'A BARE FILENAME IS RESOLVED FROM src/boot AND REPORTED, which is the shipped defect',
    audit(corpus(), { manifest: { commands: [{ commandName: 'y', filePath: 'x.js' }] } }).some(
      (p) => p.includes('src/boot/x.ts') && p.includes('not a tracked file')
    )
  )

  // Rule 2.
  check(
    'A WIRED RAIL NOTHING REACHES FAILS, which is clause (a) itself',
    audit(
      corpus().filter((f) => f.path !== `${SRC}/cmd/x.ts`),
      {
        manifest: { commands: [{ commandName: 'x', filePath: '../boot/index.js' }] },
      }
    ).some((p) => p.includes('config.ai.vision') && p.includes('declared WIRED'))
  )
  check(
    'A REFUSED RAIL THE VALIDATOR DOES NOT NAME FAILS',
    audit(corpus().map((f) => (f.path === VALIDATOR ? file(VALIDATOR, 'const x = 1\n') : f))).some(
      (p) => p.includes('does not refuse it by name')
    )
  )
  check(
    'AND THE FINDING NAMES THE VALIDATOR, which the mutant corpus insisted on',
    audit(corpus().map((f) => (f.path === VALIDATOR ? file(VALIDATOR, 'const x = 1\n') : f))).some(
      (p) => p.startsWith(`${VALIDATOR}:`)
    )
  )
  check(
    'and the refusal inside a COMMENT does not count, since a comment refuses nothing',
    audit(
      corpus().map((f) =>
        f.path === VALIDATOR
          ? file(
              VALIDATOR,
              '// config.ai.documents is declared and this satellite consumes it NOWHERE\n'
            )
          : f
      )
    ).some((p) => p.includes('does not refuse it by name'))
  )
  check(
    'a rail REFUSED AT BOOT that nothing reaches passes, and needs no tooling row to',
    audit(harnessLess(), { rails: REFUSED_RAILS }).length === 0
  )
  check(
    'A REFUSED RAIL THAT BECOMES REACHED FAILS, which is good news and red on purpose',
    audit(corpus(), { rails: REFUSED_RAILS }).some((p) =>
      p.includes('REFUSED AT BOOT and a root now reaches')
    )
  )
  // The third status, in both directions and with its own anti-inert arm.
  check(
    'A CONFORMANCE-ONLY RAIL THE HARNESS STOPPED CALLING FAILS, which is K1 coming back',
    audit(harnessLess()).some(
      (p) => p.includes('CONFORMANCE-ONLY and no root reaches') && p.includes('config.ai.documents')
    )
  )
  check(
    'A CONFORMANCE-ONLY RAIL A REQUEST PATH REACHES FAILS, which is what makes it not a carve-out',
    audit(
      corpus().map((f) =>
        f.path === `${SRC}/boot/index.ts`
          ? file(f.path, f.source + "import '../extraction/document_paginate.js'\n")
          : f
      )
    ).some((p) => p.includes('CONFORMANCE-ONLY and a root other than'))
  )
  check(
    'a conformance-only row naming an entry that is not there fails, since it could never fire',
    audit(corpus(), {
      rails: RAILS.map((rail) =>
        rail.status === 'conformance-only' ? { ...rail, reachedOnlyFrom: `${SRC}/gone.ts` } : rail
      ),
    }).some((p) => p.includes('names no tracked file'))
  )
  check(
    'a rail row naming a module that is not tracked fails',
    auditConfigRails({
      files: corpus(),
      exportsMap: EXPORTS,
      manifest: MANIFEST_OK,
      tooling: {},
      rails: [{ block: 'config.ai.gone', rail: `${SRC}/gone.ts`, status: 'wired' }],
    }).some((p) => p.includes('is not a tracked file'))
  )

  // Rule 3.
  check(
    'AN ORPHAN WITH NO ROW FAILS, and the message says what the three ways out are',
    audit(corpus([file(`${SRC}/stray.ts`, 'export const s = 1\n')])).some(
      (p) => p.includes('stray.ts') && p.includes('no row says why')
    )
  )
  check(
    'an orphan DECLARED as tooling-only passes',
    audit(corpus([file(`${SRC}/stray.ts`, 'export const s = 1\n')]), {
      tooling: { [`${SRC}/stray.ts`]: 'read by a spec' },
    }).length === 0
  )
  check(
    'and a tooling-only row that became reached fails, so the list only shrinks',
    audit(corpus(), {
      tooling: { [`${SRC}/extraction/reference_gate.ts`]: 'read by a spec' },
    }).some((p) => p.includes('only shrinks'))
  )
  check(
    'a tooling-only row naming an untracked file fails',
    audit(corpus(), { tooling: { [`${SRC}/vanished.ts`]: 'read by a spec' } }).some((p) =>
      p.includes('not a tracked file')
    )
  )

  // The walk.
  check(
    'A CYCLE TERMINATES, which the honesty bound doubted',
    audit(
      corpus([
        file(`${SRC}/a.ts`, "import './b.js'\n"),
        file(`${SRC}/b.ts`, "import './a.js'\n"),
      ]).map((f) =>
        f.path === `${SRC}/boot/index.ts`
          ? file(
              `${SRC}/boot/index.ts`,
              "import '../extraction/reference_gate.js'\nimport '../config/validate_config.js'\n" +
                "import '../a.js'\n"
            )
          : f
      )
    ).length === 0
  )
  check(
    'an `import type` is an edge, because a declared dependency is a dependency',
    reachableFrom(
      [`${SRC}/boot/index.ts`],
      [
        file(`${SRC}/boot/index.ts`, "import type { T } from '../t.js'\n"),
        file(`${SRC}/t.ts`, 'export type T = 1\n'),
      ]
    ).has(`${SRC}/t.ts`)
  )
  check(
    'a dynamic import is an edge too',
    reachableFrom(
      [`${SRC}/boot/index.ts`],
      [
        file(`${SRC}/boot/index.ts`, "await import('../d.js')\n"),
        file(`${SRC}/d.ts`, 'export const d = 1\n'),
      ]
    ).has(`${SRC}/d.ts`)
  )
  check(
    'a path inside a COMMENT is not an edge',
    !reachableFrom(
      [`${SRC}/boot/index.ts`],
      [
        file(`${SRC}/boot/index.ts`, "// import '../d.js'\n"),
        file(`${SRC}/d.ts`, 'export const d = 1\n'),
      ]
    ).has(`${SRC}/d.ts`)
  )
  check(
    'a directory specifier resolves through index.ts',
    reachableFrom(
      [`${SRC}/boot/index.ts`],
      [
        file(`${SRC}/boot/index.ts`, "import '../tools/index.js'\n"),
        file(`${SRC}/tools/index.ts`, 'export const t = 1\n'),
      ]
    ).has(`${SRC}/tools/index.ts`)
  )
  check(
    'an unresolvable specifier is not an error, since a .json import is not a module here',
    audit(
      corpus().map((f) =>
        f.path === `${SRC}/boot/index.ts`
          ? file(
              `${SRC}/boot/index.ts`,
              "import '../extraction/reference_gate.js'\nimport '../config/validate_config.js'\n" +
                "import data from './commands.json'\n"
            )
          : f
      )
    ).length === 0
  )

  // Rule 4.
  check(
    'ANTI-INERT: a table with no wired row fails',
    auditConfigRails({
      files: corpus(),
      exportsMap: EXPORTS,
      manifest: MANIFEST_OK,
      tooling: {
        [`${SRC}/extraction/reference_gate.ts`]: 'r',
        [`${SRC}/images/image_prepare.ts`]: 'r',
      },
      rails: RAILS.filter((rail) => rail.status !== 'wired'),
    }).some((p) => p.includes('no rail in the table is declared WIRED'))
  )

  console.log(`check-ai-config-rail-reachable self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
