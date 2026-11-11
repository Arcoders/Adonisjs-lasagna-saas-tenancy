#!/usr/bin/env node
/**
 * The AI satellite's carry, as the one step that writes the landing files and the ledger a later gate
 * reverses them with.
 *
 * WHAT IT DOES. It reads `ai-carry-census.json`, takes each frozen body from
 * `git show e861abd:packages/ai/<path>` and never from a working tree, writes it byte for byte at
 * `packages/ai/<path>`, and then makes the one edit the carry admits: it re-points every module
 * specifier that names the kernel's old package to the entry that publishes those names today. The
 * destination of a name is read from the nineteen committed goldens of sol and the three of the
 * satellites, and never from a design table, because a table says what was decided and a golden says
 * what is published.
 *
 * WHY THE REWRITE UNIT IS THE WHOLE STATEMENT. A pair of texts is reversible by replacement only if the
 * old text is recoverable from the new one without ambiguity, and a bare specifier is not: one file
 * imports from `/services` twice and the two statements land in different entries, so a global swap of
 * that specifier would send both to one place and the reversal would put back a file that never existed.
 * Recording the statement makes every pair unique in its file and the reversal exact. It also makes the
 * eight statements whose names SPLIT across entries expressible at all, since a split emits several
 * statements where the frozen package had one.
 *
 * THE VERDICT IS DESCRIPTIVE AND THE BLOB IS THE CONTROL. A row is `carried` when every pair differs
 * only inside a module specifier string, which `scripts/check-ai-carried-diff.mjs` judges by replacing
 * each specifier with a placeholder and comparing what is left. A row is `rewritten` when a pair touches
 * anything else, and it then carries a reason from a closed vocabulary. Neither word is what holds the
 * file: rule 1 of that gate reverses every pair and demands the frozen blob id back, so a `rewritten`
 * row cannot hide an edit it did not list any more than a `carried` one can. What the words buy is that
 * the three classes are countable, so the set of files a hand touched is a number in a report rather
 * than a thing a reader has to find.
 *
 * WHAT IT REFUSES, and this is the half that makes a re-run safe. It never overwrites a file that
 * exists, so a hand edit survives. It leaves a statement alone, naming it in the report, when any name
 * in it is published by no golden at all.
 *
 * WHERE A HAND'S ANSWER GOES, AND WHY NOT INTO THE LEDGER. Three symbols sol renamed in wave 6 are
 * `const` instances now rather than classes, so `resolver.make(CircuitBreakerService)` has nothing to
 * resolve and the CALL SITE changes rather than the import. That is a decision and not a derivation, so
 * it is declared in `ai-carry-hand.json`: the renames, as `name -> {to, as}`, which this tool's own
 * router then applies like any other destination, and the call sites, as text pairs per file. The
 * ledger stays machine written. Writing those rows by hand instead would have made rule 1 of the gate
 * prove only that a hand had been consistent with itself, which is the shape sol's nine hand-computed
 * specifiers avoid by recording the hand's answer where the tool can apply it.
 *
 * A hand rewrite whose text the frozen body does not carry is a refusal, and so is one the body carries
 * TWICE, because a replacement with two candidate places has no one place and the reversal would undo
 * both. So is one that overlaps a span the router already took.
 *
 * WHY THE BODIES ARE READ AS LATIN-1. Six files of this package carry a raw NUL byte, which is why
 * `grep` calls them binary and prints no lines while `grep -c` still answers. Decoding them as UTF-8
 * and encoding them back does not round trip, and the carry would then land six bodies whose blob ids
 * no longer match the census. Latin-1 maps every byte to the code point of the same value and back, so
 * a replacement of ASCII text inside it is exact and every other byte survives.
 *
 * Run:  node design/ai-rebuild/ai-carry-apply.mjs --corpus <dir of the repository at e861abd> [--dry]
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { blobId } from '../sol-build/carry-apply.mjs'

const HERE = import.meta.dirname
const ROOT = resolve(HERE, '../..')
const CENSUS = join(HERE, 'ai-carry-census.json')
const LEDGER = join(HERE, 'ai-carry-ledger.json')
const HAND = join(HERE, 'ai-carry-hand.json')
const FROZEN_COMMIT = 'e861abd'
const FROZEN_PACKAGE = 'packages/ai'
const OLD_PACKAGE = '@adonisjs-lasagna/saas-tenancy'
const NEW_PACKAGE = '@adonisjs-lasagna/sol'
const KIT_PACKAGE_NAME = '@adonisjs-lasagna/satellite-test-kit'
const KIT_SOURCE_DIR = 'satellite-test-kit/src/'

/** The satellite that publishes each name the kernel no longer does. Held by the satellites' goldens. */
const SATELLITES = {
  metrics: '@adonisjs-lasagna/metrics',
  compliance: '@adonisjs-lasagna/compliance',
  quotas: '@adonisjs-lasagna/quotas',
}

/**
 * Every `export`ed name of an api-extractor golden. The two forms are a declaration line and a
 * re-export list, and a golden carries both.
 */
export function namesOfGolden(text) {
  const names = new Set()
  const DECL = /^export (?:declare )?(?:abstract )?(?:class|interface|function|const|type|enum|namespace|let|var)\s+([A-Za-z_$][\w$]*)/gm
  for (const m of text.matchAll(DECL)) names.add(m[1])
  for (const m of text.matchAll(/^export \{([^}]*)\}/gm)) {
    for (const raw of m[1].split(',')) {
      const name = raw.trim().split(/\s+as\s+/).pop()?.trim()
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) names.add(name)
    }
  }
  return names
}

/** The specifier a golden filename stands for, where `sol.api.md` is the root entry. */
export function specifierOfGolden(file, pkg = NEW_PACKAGE) {
  const base = file.replace(/\.api\.md$/, '').split('.').slice(1).join('.')
  return base === '' ? pkg : `${pkg}/${base}`
}

/**
 * `name -> specifier`, over sol's goldens and the satellites'.
 *
 * A name two entries publish is WITHDRAWN from the map rather than refused, and the clash is reported.
 * Refusing the whole run was this reader's first posture and it was wrong in the direction that stops
 * work for nothing: `LucidBaseModelClass` and `LoggerLike` are each published twice, neither is a name
 * the AI imports, and a tool that will not carry a package because of a name outside its subject is a
 * tool nobody can run. Withdrawn means a statement naming one is left for a hand with its reason in the
 * report, which is the same posture as a name no golden publishes at all.
 */
export function destinationMap(root = ROOT) {
  const map = new Map()
  const clashes = []
  const ambiguous = new Set()
  const take = (name, specifier) => {
    const held = map.get(name)
    if (held !== undefined && held !== specifier) {
      clashes.push(`${name} is published by ${held} and by ${specifier}`)
      ambiguous.add(name)
      map.delete(name)
      return
    }
    if (!ambiguous.has(name)) map.set(name, specifier)
  }
  const etc = join(root, 'packages/sol/etc')
  for (const file of readdirSync(etc).filter((f) => f.endsWith('.api.md'))) {
    // The provider entry publishes one constructor and nothing a satellite imports by name, and its
    // golden's filename carries a dash that is not an entry segment, so it is not a destination here.
    if (file.startsWith('sol.providers-')) continue
    const specifier = specifierOfGolden(file)
    for (const name of namesOfGolden(readFileSync(join(etc, file), 'utf8'))) take(name, specifier)
  }
  for (const [dir, specifier] of Object.entries(SATELLITES)) {
    const golden = join(root, 'packages', dir, 'etc', `${dir}.api.md`)
    if (!existsSync(golden)) continue
    for (const name of namesOfGolden(readFileSync(golden, 'utf8'))) take(name, specifier)
  }
  return { map, clashes, ambiguous }
}

/** Every `import`/`export ... from '<spec>'` statement, as `{text, start, end, clause, specifier}`. */
export function statementsOf(source) {
  const out = []
  const STMT = /(?:^|\n)([ \t]*(?:import|export)\b([\s\S]*?)from[ \t]*(['"])([^'"]+)\3[ \t]*;?)/g
  for (const m of source.matchAll(STMT)) {
    const lead = m[0].startsWith('\n') ? 1 : 0
    out.push({
      text: m[1],
      start: m.index + lead,
      end: m.index + lead + m[1].length,
      clause: m[2],
      quote: m[3],
      specifier: m[4],
    })
  }
  return out
}

/** The names a statement's clause binds, and whether the whole clause is type only. */
export function bindingsOf(clause) {
  const braced = clause.match(/\{([\s\S]*?)\}/)
  const names = braced
    ? braced[1]
        .split(',')
        .map((raw) => {
          const trimmed = raw.trim()
          if (trimmed === '') return null
          const typeOnly = /^type\s/.test(trimmed)
          const [local, alias] = trimmed.replace(/^type\s+/, '').split(/\s+as\s+/)
          return { name: local.trim(), alias: alias?.trim() ?? null, typeOnly }
        })
        .filter((b) => b !== null)
    : []
  // `import type { X } from` leaves the word `type` behind once the braces go. Reading that as a
  // default binding made 149 of 241 statements look like default imports on this reader's first run.
  const bare = clause.replace(/\{[\s\S]*?\}/, '').replace(/^\s*type\b/, '').replace(/[\s,]/g, '')
  return { names, default: bare === '' ? null : bare, typeOnlyClause: /^\s*type\b/.test(clause) }
}

/**
 * One binding, printed back into a clause, under the name the destination publishes it as.
 *
 * A renamed symbol is the one place the printed clause differs from the frozen one. Wave 6 turned
 * three kernel service classes into `const` instances with lowercase names, so the frozen spelling is
 * not a name any entry publishes and the clause has to carry the new one. Where the frozen statement
 * already aliased the symbol the alias is kept, because the file's own body uses it.
 */
const printBinding = (b) => {
  if (b.as !== undefined) return `${b.typeOnly ? 'type ' : ''}${b.as}`
  return `${b.typeOnly ? 'type ' : ''}${b.name}${b.alias ? ` as ${b.alias}` : ''}`
}

/**
 * The replacement text for one statement, or `null` when a name in it is published by nowhere. A
 * statement whose names all land in one entry keeps its shape and swaps its specifier; a statement
 * whose names split emits one statement per destination, in the order the destinations first appear.
 */
export function repointStatement(statement, destinations, renames = new Map()) {
  const { names, typeOnlyClause } = bindingsOf(statement.clause)
  if (names.length === 0) return null
  const groups = new Map()
  for (const b of names) {
    const renamed = renames.get(b.name)
    const to = renamed?.to ?? destinations.get(b.name)
    if (to === undefined) return null
    if (!groups.has(to)) groups.set(to, [])
    groups.get(to).push(renamed === undefined ? b : { ...b, as: renamed.as })
  }
  const indent = /^[ \t]*/.exec(statement.text)[0]
  const kind = statement.text.trimStart().startsWith('export') ? 'export' : 'import'
  const semicolon = statement.text.trimEnd().endsWith(';') ? ';' : ''
  // EVERY STATEMENT IS RE-PRINTED, and the shortcut that kept the frozen shape is gone. It swapped the
  // specifier in place and left the rest alone, which looked like the conservative choice and was not:
  // every specifier this carry writes is a different LENGTH, and
  // `@adonisjs-lasagna/saas-tenancy/safe-fetch` becoming `@adonisjs-lasagna/sol/egress` is thirteen
  // characters shorter, so statements prettier had broken across four lines now fit on one and
  // prettier wants them collapsed. That shortcut left 35 lint errors over eight files, all of them
  // formatting this carry had introduced, and the repair by `lint:fix` would have edited carried
  // bodies outside the ledger that holds them. Printing from the parts is prettier-clean by
  // construction. It also closes a defect the shortcut had on its own terms: taken over a RENAMED
  // binding it left the clause naming a symbol no entry publishes while the specifier pointed at the
  // entry that does, which is code that reads repaired and does not compile.
  const lines = []
  for (const [to, bound] of groups) {
    lines.push(
      printStatement({
        kind,
        typeOnly: typeOnlyClause,
        bindings: bound.map(printBinding),
        specifier: to,
        indent,
        quote: statement.quote,
        semicolon,
      })
    )
  }
  return { text: lines.join('\n'), split: groups.size > 1 }
}

/**
 * Every occurrence of the old package in a form that is not an import statement: a dynamic import, a
 * module augmentation, a docblock and a string a spec asserts on. The specifier is swapped by the names
 * a dynamic import destructures, and by the entry's own name where there are none to read.
 */
export function otherOccurrences(source, destinations, statements) {
  const masked = new Array(source.length).fill(false)
  for (const s of statements) for (let i = s.start; i < s.end; i += 1) masked[i] = true
  const out = []
  const PAT = new RegExp(`(['"])(${OLD_PACKAGE.replace(/[/@]/g, '\\$&')}(?:/[a-z-]+)?)\\1`, 'g')
  for (const m of source.matchAll(PAT)) {
    if (masked[m.index]) continue
    const before = source.slice(Math.max(0, m.index - 200), m.index)
    // `[^{}]` and not `[^}]`, which is a defect this reader shipped and the typecheck caught rather
    // than the gate. A class that excludes only the closing brace crosses the OPENING brace of the
    // enclosing scope, so in `async function f(): Promise<number> {\n  const { x } = await import(`
    // the match ran from the function's own brace and group 1 came back as `const { x`, a name no
    // entry publishes. The site was then skipped in silence and the body landed still naming the old
    // package. The carry gate could not see it either, because a body nobody rewrote reverses to
    // itself and rule 1 is green: what caught it was `tsc` refusing to resolve the module.
    const destructured = /\{([^{}]*)\}\s*=\s*await\s+import\(\s*$/.exec(before)
    let to = null
    if (destructured !== null) {
      const names = destructured[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean)
      const dests = new Set(names.map((n) => destinations.get(n)))
      if (dests.size === 1 && !dests.has(undefined)) to = [...dests][0]
    } else {
      const entry = m[2].slice(OLD_PACKAGE.length)
      to = `${NEW_PACKAGE}${entry}`
    }
    if (to === null) continue
    out.push({ old: `${m[1]}${m[2]}${m[1]}`, new: `${m[1]}${to}${m[1]}`, start: m.index, end: m.index + m[0].length })
  }
  return out
}

/**
 * The specifier that reaches one module of sol's carried test harness from a file of this package.
 *
 * THE TEST KIT IS NOT A PACKAGE HERE AND THAT IS A DECISION WAVE 2 ALREADY TOOK. The frozen monorepo
 * had `packages/satellite-test-kit`, and the kernel's carry brought six of its sixteen modules into
 * `packages/sol/tests/helpers/` instead, where `packages/quotas/bin/test.ts` records in its own words
 * that the kit's other consumers rewire to this home later. The AI satellite is the first of them. So
 * the eleven sites that import the kit do not get a package rename: they get a source path, computed
 * from the importing file's own depth, which is the shape the three satellites here already use.
 */
export function kitSpecifier(fromPath, moduleFile, home = 'sol/tests/helpers') {
  const depth = fromPath.split('/').length - 1
  return `${'../'.repeat(depth + 1)}${home}/${moduleFile}`
}

/** Prettier's own print width, from `@adonisjs/prettier-config`, which this repository extends. */
export const PRINT_WIDTH = 100

/**
 * One import or export statement, printed the way prettier prints it: on one line when it fits inside
 * the print width, and broken with a trailing comma per binding when it does not.
 */
export function printStatement({ kind, typeOnly, bindings, specifier, indent, quote, semicolon }) {
  const head = `${indent}${kind}${typeOnly ? ' type' : ''}`
  const tail = `from ${quote}${specifier}${quote}${semicolon}`
  const oneLine = `${head} { ${bindings.join(', ')} } ${tail}`
  if (oneLine.length <= PRINT_WIDTH) return oneLine
  const inner = bindings.map((b) => `${indent}  ${b},`).join('\n')
  return `${head} {\n${inner}\n${indent}} ${tail}`
}

/** Replace a set of non-overlapping spans, right to left, so earlier offsets stay valid. */
export function applySpans(source, spans) {
  const sorted = [...spans].sort((a, b) => b.start - a.start)
  let out = source
  for (const s of sorted) out = out.slice(0, s.start) + s.new + out.slice(s.end)
  return out
}

/** Is every pair's change confined to a module specifier string? */
export function specifierOnly(pairs) {
  const blank = (text) => text.replace(/(['"])[^'"\n]*\1/g, (m) => `${m[0]}SPECIFIER${m[0]}`)
  return pairs.every(([from, to]) => blank(from) === blank(to))
}

function main(argv) {
  const at = argv.indexOf('--corpus')
  const corpus = at === -1 ? process.env.SOL_FROZEN_CORPUS?.trim() : argv[at + 1]?.trim()
  if (!corpus) {
    console.error('ai-carry-apply: this tool reads the frozen monorepo and has no corpus.')
    console.error('Run:  node design/ai-rebuild/ai-carry-apply.mjs --corpus <dir of the repository at e861abd>')
    process.exit(2)
  }
  const dry = argv.includes('--dry')
  const census = JSON.parse(readFileSync(CENSUS, 'utf8'))
  const { map: destinations, clashes } = destinationMap()
  if (clashes.length > 0) {
    console.log(`ai-carry-apply: ${clashes.length} name(s) are published by two entries and are withdrawn from the map:`)
    for (const c of clashes) console.log(`  - ${c}`)
  }

  const hand = existsSync(HAND) ? JSON.parse(readFileSync(HAND, 'utf8')) : {}
  const renames = new Map(Object.entries(hand.renames ?? {}))
  const bodies = hand.bodies ?? {}
  const kit = hand.testKitModules ?? {}
  const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : {}
  const left = []
  let written = 0
  let skipped = 0
  let repointed = 0
  let splits = 0

  for (const path of Object.keys(census.files)) {
    const destination = join(ROOT, FROZEN_PACKAGE, path)
    const frozen = execFileSync('git', ['-C', corpus, 'show', `${FROZEN_COMMIT}:${FROZEN_PACKAGE}/${path}`], {
      maxBuffer: 1 << 28,
    })
    const recordedBlob = blobId(frozen)
    if (recordedBlob !== census.files[path].blob) {
      console.error(`ai-carry-apply: ${path} hashes to ${recordedBlob} and the census says ${census.files[path].blob}`)
      process.exit(2)
    }
    if (existsSync(destination)) {
      skipped += 1
      continue
    }

    const source = frozen.toString('latin1')
    const handRow = bodies[path]
    const pairs = []
    let body = source
    const spans = []
    // A WHOLE BODY A HAND REPLACES skips the router entirely, and it has to: every hand pair is
    // refused when it overlaps a span the router took, and a pair covering the file overlaps all of
    // them. The three integration runners are this case. Their frozen bodies survive IN the ledger as
    // the pair's old text, so the day the harness lands the originals are one reversal away.
    const whole = typeof handRow?.whole === 'string' ? handRow.whole : null
    if (whole !== null) {
      spans.push({ start: 0, end: source.length, new: whole })
      pairs.push([source, whole])
    } else if (
      // The third test is not redundant: two files import the kit by a SOURCE PATH across the frozen
      // monorepo's packages, so they carry neither package name and a guard that tested only those two
      // left them pointing at a package this repository does not have.
      source.includes(OLD_PACKAGE) ||
      source.includes(KIT_PACKAGE_NAME) ||
      source.includes(KIT_SOURCE_DIR)
    ) {
      // The kit's names resolve to a SOURCE PATH and the path depends on the importing file, so the
      // map is per file rather than shared.
      const perFile = new Map(destinations)
      for (const [name, moduleFile] of Object.entries(kit)) perFile.set(name, kitSpecifier(path, moduleFile))
      const statements = statementsOf(source)
      for (const s of statements) {
        const kitModule = /satellite-test-kit\/src\/(.+)$/.exec(s.specifier)
        if (kitModule !== null) {
          // Already a source path in the frozen package, so only its directory moves and the clause
          // is untouched: there is no name to route.
          const to = kitSpecifier(path, kitModule[1])
          const cut = s.text.lastIndexOf(s.specifier)
          const text = `${s.text.slice(0, cut)}${to}${s.text.slice(cut + s.specifier.length)}`
          spans.push({ start: s.start, end: s.end, new: text })
          pairs.push([s.text, text])
          continue
        }
        if (!s.specifier.startsWith(OLD_PACKAGE) && s.specifier !== KIT_PACKAGE_NAME) continue
        const replacement = repointStatement(s, perFile, renames)
        if (replacement === null) {
          left.push(`${path}: ${s.text.replace(/\s+/g, ' ').trim().slice(0, 110)}`)
          continue
        }
        spans.push({ start: s.start, end: s.end, new: replacement.text })
        pairs.push([s.text, replacement.text])
        if (replacement.split) splits += 1
      }
      for (const o of otherOccurrences(source, perFile, statements)) {
        spans.push(o)
        pairs.push([o.old, o.new])
      }
    }
    // The hand's rewrites are the call sites a rename reaches, and nothing else may be in here: the
    // ledger stays machine written, and what a hand decided is a committed artefact a reviewer reads.
    for (const [from, to] of handRow?.rewrites ?? []) {
      if (to === '') {
        console.error(`ai-carry-apply: ${path}: a hand rewrite replaces with the empty string, which is a deletion.`)
        console.error('  A deletion has no anchor to reverse, so give the pair enough context that the new text is not')
        console.error('  empty. The gate reports this too, and it cost one run before either of them did.')
        process.exit(2)
      }
      const at = source.indexOf(from)
      if (at === -1) {
        console.error(`ai-carry-apply: ${path}: a hand rewrite names text the frozen body does not carry:`)
        console.error(`  ${JSON.stringify(from.slice(0, 120))}`)
        process.exit(2)
      }
      if (source.indexOf(from, at + 1) !== -1) {
        console.error(`ai-carry-apply: ${path}: a hand rewrite names text the frozen body carries twice, so the`)
        console.error(`  replacement has no one place: ${JSON.stringify(from.slice(0, 120))}`)
        process.exit(2)
      }
      const end = at + from.length
      if (spans.some((s) => at < s.end && s.start < end)) {
        console.error(`ai-carry-apply: ${path}: a hand rewrite overlaps one the router already made.`)
        process.exit(2)
      }
      spans.push({ start: at, end, new: to })
      pairs.push([from, to])
    }
    if (pairs.length > 0) {
      body = applySpans(source, spans)
      repointed += 1
    }

    if (!dry) {
      mkdirSync(dirname(destination), { recursive: true })
      writeFileSync(destination, Buffer.from(body, 'latin1'))
    }
    // AN api-extractor GOLDEN IS NOT SOURCE. It is the output of running the extractor over the built
    // package, so the frozen one is a baseline and not a body a later state has to reverse to:
    // `scripts/check-api-report.mjs --update` rewrites it the moment the surface moves, which on this
    // carry it did. The row keeps the frozen blob, so the baseline stays diffable, and
    // `check-ai-carried-diff.mjs` rule 5 holds the word while rule 1 steps aside. What holds the file
    // is the ABI gate, which re-extracts on every pass and refuses a one-character difference.
    const generated = /^etc\/[A-Za-z0-9_.-]+\.api\.md$/.test(path)
    const carried = pairs.length === 0 || specifierOnly(pairs)
    ledger[path] = generated
      ? {
          to: `${FROZEN_PACKAGE}/${path}`,
          frozenBlob: recordedBlob,
          verdict: 'regenerated',
          why: 'regenerated-golden',
          rewrites: [],
        }
      : {
          to: `${FROZEN_PACKAGE}/${path}`,
          frozenBlob: recordedBlob,
          verdict: carried ? 'carried' : 'rewritten',
          ...(carried ? {} : { why: handRow?.why ?? 'entry-split' }),
          rewrites: pairs,
        }
    written += 1
  }

  if (!dry) {
    const sorted = {}
    for (const key of Object.keys(ledger).sort()) sorted[key] = ledger[key]
    writeFileSync(LEDGER, `${JSON.stringify(sorted, null, 1)}\n`)
  }

  const verdicts = {}
  for (const row of Object.values(ledger)) verdicts[row.verdict] = (verdicts[row.verdict] ?? 0) + 1
  console.log(
    `ai-carry-apply${dry ? ' --dry' : ''}: ${written} file(s) ${dry ? 'would land' : 'landed'}, ${skipped} already present, ` +
      `${repointed} re-pointed, ${splits} statement(s) split`
  )
  console.log(`  verdicts: ${Object.entries(verdicts).map(([v, n]) => `${v} ${n}`).join(', ')}`)
  if (left.length > 0) {
    console.log(`  ${left.length} statement(s) LEFT for a hand, because a name in them is published by no golden:`)
    for (const l of left) console.log(`    - ${l}`)
  }
}

function selfTest() {
  let cases = 0
  let failures = 0
  const ok = (label, condition) => {
    cases += 1
    if (!condition) {
      failures += 1
      console.error(`  FAIL ${label}`)
    }
  }

  ok('a declaration line of a golden is a published name', namesOfGolden('export function safeFetch(): void;').has('safeFetch'))
  ok('a declared const is a published name', namesOfGolden('export const tracer: TenantTracer;').has('tracer'))
  ok('a declare form is a published name', namesOfGolden('export declare class A {}').has('A'))
  ok('a re-export list is published', namesOfGolden('export { a, b as c }').has('c'))
  ok('a re-export list keeps the local name too', namesOfGolden('export { a, b as c }').has('a'))
  ok('prose naming an export is not a published name', namesOfGolden(' * export function nope(): void;').size === 0)

  ok('the root golden is the bare package', specifierOfGolden('sol.api.md') === NEW_PACKAGE)
  ok('an entry golden is the package and its entry', specifierOfGolden('sol.egress.api.md') === `${NEW_PACKAGE}/egress`)
  ok('a satellite golden is its own package', specifierOfGolden('quotas.api.md', '@adonisjs-lasagna/quotas') === '@adonisjs-lasagna/quotas')

  const one = statementsOf("import { a } from 'x'\n")
  ok('a statement is found with its specifier', one.length === 1 && one[0].specifier === 'x')
  ok('the statement text excludes the leading newline', statementsOf("\nimport { a } from 'x'")[0].text.startsWith('import'))
  const multi = statementsOf("import {\n  a,\n  b,\n} from 'x'\n")
  ok('a statement crossing newlines is one statement', multi.length === 1)
  ok('its clause carries both names', bindingsOf(multi[0].clause).names.length === 2)
  ok('an export from is a statement', statementsOf("export { a } from 'x'").length === 1)
  ok('a bare side effect import is not a from statement', statementsOf("import 'x'").length === 0)
  ok('a dynamic import is not a from statement', statementsOf("const { a } = await import('x')").length === 0)

  ok('a type only clause is recognised', bindingsOf(' type { A } ').typeOnlyClause === true)
  ok('a type only clause has no default binding', bindingsOf(' type { A } ').default === null)
  ok('a default binding is read', bindingsOf(' tenancy ').default === 'tenancy')
  ok('a default beside a brace is read', bindingsOf(' d, { A } ').default === 'd')
  ok('an alias keeps the local name', bindingsOf(' { a as b } ').names[0].name === 'a')
  ok('an alias is carried', bindingsOf(' { a as b } ').names[0].alias === 'b')
  ok('a per name type modifier is carried', bindingsOf(' { type A, b } ').names[0].typeOnly === true)

  const dest = new Map([['A', 'p/one'], ['B', 'p/two']])
  const single = repointStatement(statementsOf("import { A } from 'old'")[0], dest)
  ok('a single destination statement keeps its shape', single.text === "import { A } from 'p/one'")
  ok('a single destination statement is not a split', single.split === false)
  const split = repointStatement(statementsOf("import { A, B } from 'old'")[0], dest)
  ok('a split emits one statement per destination', split.text.split('\n').length === 2)
  ok('a split is marked', split.split === true)
  ok('a split keeps the first destination first', split.text.split('\n')[0].includes('p/one'))
  const splitType = repointStatement(statementsOf("import type { A, B } from 'old'")[0], dest)
  ok('a split of a type only clause stays type only', splitType.text.split('\n').every((l) => l.includes('import type')))
  const indented = repointStatement(statementsOf("  import { A, B } from 'old'")[0], dest)
  ok('a split keeps the indent', indented.text.split('\n').every((l) => l.startsWith('  ')))
  const semi = repointStatement(statementsOf("import { A, B } from 'old';")[0], dest)
  ok('a split keeps the semicolon', semi.text.split('\n').every((l) => l.endsWith(';')))
  const renames = new Map([['Old', { to: 'p/three', as: 'neu' }]])
  const renamed = repointStatement(statementsOf("import { Old } from 'old'")[0], dest, renames)
  ok('a renamed symbol routes to the entry its rename names', renamed.text.includes('p/three'))
  ok('a renamed symbol is printed under its new spelling', renamed.text.includes('{ neu }'))
  ok('a renamed symbol is not aliased back to the frozen spelling', !renamed.text.includes('as Old'))
  const mixed = repointStatement(statementsOf("import { A, Old } from 'old'")[0], dest, renames)
  ok('a rename beside a routed name is a split', mixed.text.split('\n').length === 2)
  ok('a rename is unroutable without its entry in the rename map', repointStatement(statementsOf("import { Old } from 'old'")[0], dest) === null)
  ok('an unroutable name leaves the statement alone', repointStatement(statementsOf("import { Z } from 'old'")[0], dest) === null)
  ok('a clause with no names is left alone', repointStatement(statementsOf("import d from 'old'")[0], dest) === null)

  const dyn = `const { A } = await import('${OLD_PACKAGE}/services')`
  const dynOut = otherOccurrences(dyn, dest, statementsOf(dyn))
  ok('a dynamic import is re-pointed by the names it destructures', dynOut.length === 1 && dynOut[0].new.includes('p/one'))
  // The enclosing brace is the whole point of this case: without it the reader passed and the real
  // package still landed with two unrewritten dynamic imports.
  const nested = `async function f(): Promise<number> {\n  const { A } = await import('${OLD_PACKAGE}')\n}`
  const nestedOut = otherOccurrences(nested, dest, statementsOf(nested))
  ok(
    'a dynamic import inside a function body is re-pointed, past the brace of the scope that holds it',
    nestedOut.length === 1 && nestedOut[0].new.includes('p/one')
  )
  const deeper = `class C {\n  m() {\n    const { B } = await import('${OLD_PACKAGE}/services')\n  }\n}`
  ok(
    'a dynamic import two scopes deep is re-pointed',
    otherOccurrences(deeper, dest, statementsOf(deeper))[0]?.new.includes('p/two') === true
  )
  const aug = `declare module '${OLD_PACKAGE}/types' {}`
  const augOut = otherOccurrences(aug, dest, statementsOf(aug))
  ok('a module augmentation is re-pointed by its own entry', augOut[0].new.includes(`${NEW_PACKAGE}/types`))
  const inStatement = `import { A } from '${OLD_PACKAGE}/services'`
  ok(
    'an occurrence inside a from statement is not counted twice',
    otherOccurrences(inStatement, dest, statementsOf(inStatement)).length === 0
  )

  const printed = (bindings, specifier, indent = '') =>
    printStatement({ kind: 'import', typeOnly: false, bindings, specifier, indent, quote: "'", semicolon: '' })
  const lineCount = (text) => text.split('\n').length
  const wide = ['A'.repeat(80), 'B'.repeat(80)]
  ok('a short clause prints on one line', printed(['A', 'B'], 'x') === "import { A, B } from 'x'")
  ok('a clause that fits stays on one line', lineCount(printed(['A'.repeat(60)], 'x')) === 1)
  ok('a clause past the width breaks', lineCount(printed(wide, 'x')) === 4)
  ok('a broken clause carries a trailing comma per binding', printed(wide, 'x').includes('A,' + '\n'))
  ok(
    'a broken clause keeps the indent on every line',
    printed(wide, 'x', '  ')
      .split('\n')
      .every((l) => l.startsWith('  '))
  )
  ok(
    'a type only clause prints the modifier once',
    printStatement({ kind: 'import', typeOnly: true, bindings: ['A'], specifier: 'x', indent: '', quote: "'", semicolon: '' }) ===
      "import type { A } from 'x'"
  )
  // THE WIDTH IS THE WHOLE POINT: a frozen statement broken across lines for a long specifier has
  // to collapse when the new one is shorter, or prettier calls the result an error.
  const longFrozen = [
    'import {',
    '  isPinRefusal,',
    '  SafeFetchError,',
    "} from '" + OLD_PACKAGE + "/safe-fetch'",
  ].join('\n')
  const toEgress = new Map([
    ['isPinRefusal', NEW_PACKAGE + '/egress'],
    ['SafeFetchError', NEW_PACKAGE + '/egress'],
  ])
  const collapsed = repointStatement(statementsOf(longFrozen)[0], toEgress)
  ok('a frozen multi-line statement collapses when its new specifier is shorter', lineCount(collapsed.text) === 1)
  ok('and it is not reported as a split', collapsed.split === false)

  ok('a bin file reaches the harness two levels up', kitSpecifier('bin/test.ts', 'runner_entries.js') === '../../sol/tests/helpers/runner_entries.js')
  ok('a tests/helpers file reaches it three up', kitSpecifier('tests/helpers/x.ts', 'real_pg.js') === '../../../sol/tests/helpers/real_pg.js')
  ok(
    'a four-deep spec reaches it five up',
    kitSpecifier('tests/@guarantees/behavior/integration/x.spec.ts', 'eval_set.js') ===
      '../../../../../sol/tests/helpers/eval_set.js'
  )
  ok('a root file reaches it one up', kitSpecifier('configure.ts', 'guarantees.js') === '../sol/tests/helpers/guarantees.js')

  ok(
    'two spans are applied right to left',
    applySpans('abcdef', [{ start: 0, end: 1, new: 'XX' }, { start: 4, end: 5, new: 'YY' }]) === 'XXbcdYYf'
  )

  ok('a specifier only pair is specifier only', specifierOnly([["import { a } from 'x'", "import { a } from 'y'"]]))
  ok('a pair that changes a name is not', !specifierOnly([["import { a } from 'x'", "import { b } from 'x'"]]))
  ok('a pair that splits is not', !specifierOnly([["import { a, b } from 'x'", "import { a } from 'y'\nimport { b } from 'z'"]]))
  ok('an empty pair list is specifier only', specifierOnly([]))

  const bytes = Buffer.from([0x61, 0x00, 0x62, 0xff])
  ok('latin-1 round trips a NUL and a high byte', Buffer.from(bytes.toString('latin1'), 'latin1').equals(bytes))

  console.log(`ai-carry-apply --self-test: ${cases} case(s), ${failures} failure(s)`)
  if (failures > 0) process.exit(1)
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard that tests it is a silent no-op, and a run that examined nothing exits 0.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
