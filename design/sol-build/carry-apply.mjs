#!/usr/bin/env node
/**
 * Wave 2's carry, as the one step that writes the landing files and the ledger that lets a later gate
 * prove what it wrote.
 *
 * WHAT IT DOES, in the order `20-execution.md` fixes: it reads each landing row of `CARRY-MANIFEST.md`
 * from `PLACEMENT`, takes the frozen body from `git show e861abd:packages/core/<path>` and never from a
 * working tree (the frozen checkout carries untracked files), writes it byte for byte at the row's
 * destination, and then makes the only two edits a `carried` row admits: it rewrites each relative
 * specifier to the text that resolves to the same declaration from the new location, and it appends the
 * named export MFT-07 forces beside a default binding.
 *
 * WHAT IT RECORDS. For every `carried` row, `carry-ledger.json` holds the git blob id of the frozen body
 * and the edits the committed body carries, which is what makes a reversal possible. A `rewritten` row is
 * carried by the same two steps and then edited by hand for the reasons its row names, so it has no
 * ledger entry: its authority is the reason word.
 *
 * WHAT READS THE LEDGER IS `scripts/check-carried-diff.mjs`, AND IT DID NOT EXIST FOR THE TWO COMMITS
 * THIS BLOCK CLAIMED IT DID. It said in the present tense that the gate reverses those edits and demands
 * the frozen blob id back, so that a `carried` file edited by hand was red, while there was no such file
 * in the repository: the closing round of `WAVE-2-2026-10-31-the-carry.md` changed a carried security
 * guard so that `isSafeIdentifier` accepted any string, and every gate here stayed green, which is its
 * finding 3. The gate landed afterwards with its own self-test and a register row, so the carried rows are
 * now held and not merely reversible. Two things it taught this file are worth knowing before running it
 * again: a `frozenBlob` is not a root of trust by itself, which is why the gate holds every row against
 * the carry census and against `git ls-tree` where the frozen tree is reachable; and the nine specifiers
 * below are written down there, keyed by the declaration rather than by the file.
 *
 * ALSO MEASURED BY THAT ROUND, and it is why a re-run is not a repair: for 9 rows the committed specifier
 * is one this tool does not compute. `mapTo` sends a specifier to the new path of the target FILE, and
 * where the target row is `rewritten` with `seam-types` or `split` the declaration has left that file, so
 * a fresh run writes 9 modules that do not compile. Those 9 carry a specifier a hand computed and the
 * ledger records the hand's answer, which reverses correctly and keeps the row's verdict true. Do not run
 * this tool again over a clean tree expecting the committed result.
 *
 * WHAT IT REFUSES. It never overwrites a file that exists, so a rewrite made by hand survives a re-run,
 * and it leaves a specifier alone, naming it in the report, when it resolves to nothing that lands. The
 * 14 specifiers that name a departing file and the 4 that name a dropped barrel with no successor are
 * the hand edits the `rewritten` reasons stand for.
 *
 * Run:  node design/sol-build/carry-apply.mjs --corpus C:\multitenancy-package [--dry]
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLACEMENT, MODULE_ENTRY_FILES, layoutDirectories, DESTINATION_ROOT } from './build-carry-manifest.mjs'
import { declaredNames, stripComments } from './carry-readers.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const FROZEN_COMMIT = 'e861abd'
const LEDGER = 'design/sol-build/carry-ledger.json'

/** The git blob id of a body, which is what `git hash-object` prints and what a ledger row pins. */
export function blobId(body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8')
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex')
}

/**
 * Every specifier site of a source, with the offsets of the specifier text inside the ORIGINAL source.
 * Matching runs over the comment-stripped copy, which is the same length, so an offset is valid in both.
 */
export function specifierSites(source) {
  const clean = stripComments(source)
  const sites = []
  const push = (start, spec) => sites.push({ start, end: start + spec.length, spec })
  for (const m of clean.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'";]*?from\s*(['"])([^'"]+)\1/g)) {
    push(m.index + m[0].length - 1 - m[2].length, m[2])
  }
  for (const m of clean.matchAll(/(?:^|\n)\s*import\s*(['"])([^'"]+)\1/g)) {
    push(m.index + m[0].length - 1 - m[2].length, m[2])
  }
  for (const m of clean.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g)) {
    push(m.index + m[0].lastIndexOf(m[1] + m[2] + m[1]) + 1, m[2])
  }
  const seen = new Set()
  return sites
    .filter((s) => (seen.has(s.start) ? false : (seen.add(s.start), true)))
    .sort((a, b) => a.start - b.start)
}

/** `from` and `to` are frozen/new paths relative to the package root; the result keeps the `.js` style. */
export function relativeSpecifier(fromFile, toFile) {
  let rel = path.posix.relative(path.posix.dirname(fromFile), toFile).replace(/\.ts$/, '.js')
  if (!rel.startsWith('.')) rel = './' + rel
  return rel
}

/** Where a specifier written in a frozen file points, as a frozen path, or null when nothing there is a file. */
export function resolveFrozen(tree, fromFile, spec) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec))
  return [base.replace(/\.js$/, '.ts'), base + '.ts', base + '/index.ts', base].find((c) => tree.has(c)) ?? null
}

/**
 * The directories that carry a barrel, and the module each module entry names, read from the layout
 * table rather than listed: `24-layout.md` section 3 is the authority and the generator already holds
 * the rows against it.
 */
export function barrelDirectories(layoutText) {
  const { owners } = layoutDirectories(layoutText)
  const moduleEntries = new Set(Object.keys(MODULE_ENTRY_FILES))
  const byEntry = new Map()
  for (const [dir, entry] of owners) {
    if (entry === 'none' || moduleEntries.has(entry)) continue
    if (entry.includes(',')) continue
    if (!byEntry.has(entry)) byEntry.set(entry, [])
    byEntry.get(entry).push(dir)
  }
  return byEntry
}

/**
 * Rewrite the relative specifiers of one landing file. `mapTo(frozenTarget)` returns the new path of a
 * target (relative to the package root) or null when the target lands nowhere, in which case the
 * specifier is kept as written and returned in `unmapped` for the hand edit its row stands for.
 */
export function rewriteSpecifiers({ source, frozenPath, newPath, tree, mapTo }) {
  const edits = []
  const unmapped = []
  let out = ''
  let cursor = 0
  for (const site of specifierSites(source)) {
    if (!site.spec.startsWith('.')) continue
    const target = resolveFrozen(tree, frozenPath, site.spec)
    const mapped = target ? mapTo(target) : null
    if (!mapped) {
      unmapped.push({ spec: site.spec, target })
      continue
    }
    const next = relativeSpecifier(newPath, mapped)
    if (next === site.spec) continue
    out += source.slice(cursor, site.start) + next
    cursor = site.end
    edits.push([site.spec, next])
  }
  return { body: out + source.slice(cursor), edits, unmapped }
}

/**
 * The name a default binding also needs as a named export, or null when it has it already.
 * `export default class X`, `export default function X` and `const X = ...; export default X` all
 * declare X in the file, and `declaredNames` already reads all three; an anonymous default has no name
 * and is returned as `{ anonymous: true }` for the hand edit.
 */
export function namedExportNeeded(source) {
  const clean = stripComments(source)
  if (!/^export\s+default\s/m.test(clean)) return null
  const named =
    /^export\s+default\s+(?:abstract\s+)?(?:async\s+)?(?:class|function\*?)\s+([A-Za-z_$][\w$]*)/m.exec(clean) ??
    /^export\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/m.exec(clean)
  if (!named) return { anonymous: true }
  const name = named[1]
  // `export default class extends Base {}` is an ANONYMOUS class with a heritage clause, and the regex
  // above reads `extends` as its name, so the appended line was `export { extends }`, which does not
  // parse. `implements` is the same shape. Found by the closing round of
  // `WAVE-2-2026-10-31-the-carry.md`; no file of this corpus is of either shape, so no byte moved.
  if (name === 'extends' || name === 'implements') return { anonymous: true }
  // `interface` and `type` were missing here, so a file declaring `export interface Foo` with
  // `export default Foo` was told it needed a named export it already had, and the appended line was a
  // duplicate. Same round, and again no file of this corpus is of that shape.
  if (new RegExp(String.raw`^export\s+(?:declare\s+)?(?:abstract\s+)?(?:const|let|var|function|class|enum|interface|type)\s+${name}\b`, 'm').test(clean)) return null
  if (new RegExp(String.raw`^export\s+\{[^}]*\b${name}\b[^}]*\}\s*;?\s*$`, 'm').test(clean)) return null
  if (!declaredNames(source).includes(name)) return { anonymous: true }
  return { name }
}

export function appendNamedExport(source, name) {
  const line = `export { ${name} }\n`
  return { body: (source.endsWith('\n') ? source : source + '\n') + '\n' + line, line: '\n' + line }
}

/**
 * The text of one barrel: an `export *` line per module directly in a directory the entry owns, sorted,
 * and nothing else. MFT-07 forbids a named export or an `export { x } from` in a barrel, so a barrel
 * carries no comment that could be mistaken for one and no re-export of a default.
 */
export function barrelText(entryDirs, listing) {
  const lines = []
  for (const [i, dir] of entryDirs.entries()) {
    const prefix = i === 0 ? './' : '../' + path.posix.basename(dir) + '/'
    for (const file of listing(dir)) lines.push(`export * from '${prefix}${file.replace(/\.ts$/, '.js')}'`)
  }
  return lines.join('\n') + '\n'
}

function writeBarrels(layoutText, dry) {
  const written = []
  for (const [entry, dirs] of barrelDirectories(layoutText)) {
    const listing = (dir) => {
      const abs = path.join(ROOT, DESTINATION_ROOT, dir)
      return existsSync(abs)
        ? readdirSync(abs, { withFileTypes: true })
            .filter((d) => d.isFile() && d.name.endsWith('.ts') && d.name !== 'index.ts' && !d.name.endsWith('.d.ts'))
            .map((d) => d.name)
            .sort()
        : []
    }
    const text = barrelText(dirs, listing)
    if (text.trim() === '') {
      written.push(`${entry}: no modules, no barrel`)
      continue
    }
    const target = path.join(ROOT, DESTINATION_ROOT, dirs[0], 'index.ts')
    if (!dry) writeFileSync(target, text)
    written.push(`${entry}: ${text.split('\n').length - 1} modules`)
  }
  return written
}

function selfTest() {
  let cases = 0
  const failures = []
  const say = (label, ok, detail = '') => {
    cases++
    if (!ok) failures.push(`${label}${detail ? ': ' + detail : ''}`)
  }
  const tree = new Set(['src/a/b.ts', 'src/c/d.ts', 'src/c/index.ts'])
  const src = `import x from '../c/d.js'\n// import y from '../c/d.js'\nexport * from './b.js'\nconst z = await import('../c/index.js')\n`
  const sites = specifierSites(src)
  say('sites: three, comment skipped', sites.length === 3 && sites.every((s) => src.slice(s.start, s.end) === s.spec), JSON.stringify(sites.map((s) => s.spec)))
  const r = rewriteSpecifiers({
    source: src,
    frozenPath: 'src/a/q.ts',
    newPath: 'src/z/q.ts',
    tree,
    mapTo: (t) => (t === 'src/c/d.ts' ? 'src/z/d.ts' : t === 'src/a/b.ts' ? 'src/z/b.ts' : null),
  })
  say('rewrite: moved together keeps text, others change', r.edits.length === 1 && r.edits[0][1] === './d.js', JSON.stringify(r.edits))
  say('rewrite: unmapped kept', r.unmapped.length === 1 && r.unmapped[0].spec === '../c/index.js', JSON.stringify(r.unmapped))
  say('rewrite: commented line untouched', r.body.includes("// import y from '../c/d.js'"))
  // TWO EDITS IN ONE FILE, WHICH NO CASE EXERCISED UNTIL 2026-10-31. Every rewrite case above applies
  // exactly one edit, so the cursor that stitches the untouched text between edits was never read, and
  // the closing round of `WAVE-2-2026-10-31-the-carry.md` planted `source.slice(0, site.start)` in place
  // of `source.slice(cursor, site.start)`, watched all 16 cases pass, and then measured that mutant
  // corrupting 111 of the carry's 280 outputs. The assertion is on the whole body on purpose: a count of
  // edits survives that mutant too.
  const multi = rewriteSpecifiers({
    source: `import x from '../c/d.js'\nimport y from '../a/b.js'\nexport const q = 1\n`,
    frozenPath: 'src/a/q.ts',
    newPath: 'src/z/q.ts',
    tree: new Set(['src/c/d.ts', 'src/a/b.ts']),
    mapTo: (t) => (t === 'src/c/d.ts' ? 'src/z/d.ts' : t === 'src/a/b.ts' ? 'src/z/b.ts' : null),
  })
  say(
    'rewrite: two edits stitch the text between them',
    multi.edits.length === 2 && multi.body === `import x from './d.js'\nimport y from './b.js'\nexport const q = 1\n`,
    JSON.stringify(multi.body)
  )
  // A BARE SPECIFIER IS NOT THIS TOOL'S BUSINESS, and nothing asserted it until 2026-10-31. The round
  // of `WAVE-2-2026-10-31-the-carry.md` deleted the `startsWith('.')` guard and all twenty cases passed,
  // including the four it had just added. `resolveFrozen` joins the importer's directory with the
  // specifier, so a package name that collides with a sibling directory resolves into the tree and the
  // import of a dependency is rewritten into a relative path. Even where it resolves to nothing, every
  // bare import in all 280 files joins `unmapped` and the report of specifiers owing a hand edit stops
  // being readable, which is why this asserts both halves.
  const bare = rewriteSpecifiers({
    source: `import p from 'c/d.js'\nimport { DateTime } from 'luxon'\n`,
    frozenPath: 'src/a/q.ts',
    newPath: 'src/z/q.ts',
    tree: new Set(['src/a/c/d.ts']),
    mapTo: () => 'src/z/d.ts',
  })
  say(
    'rewrite: a bare specifier is neither rewritten nor reported',
    bare.edits.length === 0 && bare.unmapped.length === 0 && bare.body === `import p from 'c/d.js'\nimport { DateTime } from 'luxon'\n`,
    JSON.stringify({ edits: bare.edits, unmapped: bare.unmapped })
  )
  // An import line at the start of a line INSIDE a block comment, which is the input on which stripping
  // actually decides anything. The two cases above that mention a comment use `//`, and the line-start
  // anchor already excludes those before the stripper runs, so both pass with the stripper removed.
  say('sites: an import line inside a block comment is not a site', specifierSites(`/*\nimport z from '../c/d.js'\n*/\nexport const w = 1\n`).length === 0)
  say('relative: sibling', relativeSpecifier('src/a/x.ts', 'src/a/y.ts') === './y.js')
  say('relative: up', relativeSpecifier('src/a/x.ts', 'src/y.ts') === '../y.js')
  say('named: class', namedExportNeeded('export default class A {}\n')?.name === 'A')
  say('named: already named', namedExportNeeded('export default class A {}\nexport { A }\n') === null)
  say('named: exported class and default', namedExportNeeded('export class A {}\nexport default A\n') === null)
  say('named: identifier default', namedExportNeeded('const a = 1\nexport default a\n')?.name === 'a')
  say('named: anonymous', namedExportNeeded('export default { a: 1 }\n')?.anonymous === true)
  say('named: no default', namedExportNeeded('export const a = 1\n') === null)
  // The two shapes that made this function emit a line that does not parse, or a duplicate one.
  say('named: anonymous class with a heritage clause', namedExportNeeded('export default class extends Base {}\n')?.anonymous === true)
  say('named: already exported interface', namedExportNeeded('export interface Foo { a: 1 }\nexport default Foo\n') === null)
  say('append: ends with newline', appendNamedExport('x\n', 'A').body === 'x\n\nexport { A }\n')
  const fakeListing = (dir) => (dir === 'src/a' ? ['x.ts', 'y.ts'] : ['z.ts'])
  say('barrel: one dir', barrelText(['src/a'], fakeListing) === "export * from './x.js'\nexport * from './y.js'\n")
  say('barrel: second owned dir is reached upward', barrelText(['src/a', 'src/b'], fakeListing).endsWith("export * from '../b/z.js'\n"))
  say('blob: empty', blobId('') === 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
  console.log(`carry-apply self-test: ${cases} cases`)
  if (failures.length) {
    for (const f of failures) console.error('FAIL ' + f)
    process.exit(1)
  }
}

function main(argv) {
  const corpus = argv.includes('--corpus') ? argv[argv.indexOf('--corpus') + 1] : null
  const dry = argv.includes('--dry')
  if (argv.includes('--barrels')) {
    for (const l of writeBarrels(readFileSync(path.join(ROOT, 'design/sol-build/24-layout.md'), 'utf8'), dry)) console.log(l)
    return
  }
  if (!corpus) {
    console.error('refusing: this reads the frozen package. Pass --corpus <dir of the repository at e861abd>')
    process.exit(2)
  }
  const git = (...args) => execFileSync('git', ['-C', corpus, ...args], { maxBuffer: 256 << 20 })
  const tree = new Set(
    git('ls-tree', '-r', '--name-only', FROZEN_COMMIT, 'packages/core')
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => l.replace('packages/core/', '')),
  )
  const layoutText = readFileSync(path.join(ROOT, 'design/sol-build/24-layout.md'), 'utf8')
  const barrels = barrelDirectories(layoutText)
  const barrelFiles = new Set([...barrels.values()].map((dirs) => `${DESTINATION_ROOT}${dirs[0]}/index.ts`))

  const newPathOf = (frozen) => {
    const row = PLACEMENT[frozen]
    if (!row) return null
    if (row[2] === 'carried' || row[2] === 'rewritten') return row[0].slice(DESTINATION_ROOT.length)
    if (row[2] === 'dropped' && frozen.endsWith('/index.ts')) {
      // a frozen barrel has a successor only where sol writes a barrel at the directory it stood in
      const cand = `${DESTINATION_ROOT}${path.posix.dirname(frozen)}/index.ts`
      if (barrelFiles.has(cand)) return cand.slice(DESTINATION_ROOT.length)
    }
    return null
  }

  const ledger = {}
  const report = { written: 0, kept: 0, skipped: [], unmapped: [], anonymous: [], named: 0, edits: 0 }
  for (const [frozen, row] of Object.entries(PLACEMENT)) {
    const [dest, , verdict] = row
    if (verdict !== 'carried' && verdict !== 'rewritten') continue
    const newPath = dest.slice(DESTINATION_ROOT.length)
    const target = path.join(ROOT, dest)
    if (existsSync(target)) {
      report.kept++
      if (verdict === 'rewritten') report.skipped.push(`${frozen}: exists, left alone`)
      continue
    }
    const raw = git('show', `${FROZEN_COMMIT}:packages/core/${frozen}`)
    let body = raw.toString('utf8')
    const entry = { frozenBlob: blobId(raw), specifiers: [], namedExport: null }
    if (frozen.endsWith('.ts')) {
      const r = rewriteSpecifiers({ source: body, frozenPath: frozen, newPath, tree, mapTo: newPathOf })
      body = r.body
      entry.specifiers = r.edits
      report.edits += r.edits.length
      for (const u of r.unmapped) report.unmapped.push(`${frozen}: ${u.spec} -> ${u.target ?? 'nothing'}`)
      // MFT-07: a module directly in a barrel entry's directory gains the named export beside its default
      const dir = path.posix.dirname(newPath)
      const inBarrelDir = [...barrels.values()].some((dirs) => dirs.includes(dir))
      const need = inBarrelDir ? namedExportNeeded(body) : null
      if (need?.name) {
        const a = appendNamedExport(body, need.name)
        body = a.body
        entry.namedExport = a.line
        report.named++
      } else if (need?.anonymous) report.anonymous.push(frozen)
    }
    if (!dry) {
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, body)
    }
    report.written++
    if (verdict === 'carried') ledger[frozen] = { to: dest, ...entry }
  }
  if (!dry && Object.keys(ledger).length) {
    const prior = existsSync(path.join(ROOT, LEDGER)) ? JSON.parse(readFileSync(path.join(ROOT, LEDGER), 'utf8')) : {}
    writeFileSync(path.join(ROOT, LEDGER), JSON.stringify({ ...prior, ...ledger }, null, 2) + '\n')
  }
  console.log(JSON.stringify({ ...report, unmapped: undefined, skipped: undefined, anonymous: undefined }))
  for (const k of ['unmapped', 'anonymous', 'skipped']) for (const l of report[k]) console.log(`${k.toUpperCase()} ${typeof l === 'string' ? l : JSON.stringify(l)}`)
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
