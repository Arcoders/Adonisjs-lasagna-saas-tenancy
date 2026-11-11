#!/usr/bin/env node
/**
 * BND-02's gate: a contract in sol names its consumers, and the naming is resolved rather than read.
 *
 * WHY IT EXISTS, and the reason is a thing in this repository rather than a principle.
 * `02-boundary.md` decides that a T2 contract stays in the kernel while its engine leaves, and the
 * known failure of that arrangement is already here to look at: `LasagnaCapabilities` is declared
 * empty, has no first-party provider, and nothing anywhere notices. `14-metering.md`'s MTR-04 lands
 * the second such contract and names three things that distinguish it, of which this is the third:
 * "a gate that fails when the contract has no importer, so this file cannot become the next empty
 * `LasagnaCapabilities`". A contract whose last consumer disappears fails CI instead of quietly
 * becoming decoration.
 *
 * THE SUBJECT IS THE TAG, AND THAT IS THE INVARIANT'S OWN HOLE RATHER THAN THIS FILE'S. BND-02's
 * mechanism is "each contract module carries a `@consumers` tag", so a contract that never got one
 * is a contract this gate cannot see. T2 is a judgement in a table of `02-boundary.md` section 4,
 * "must two or more independent satellites agree on this exact shape", and nothing in the source
 * derives it: a gate that tried to would be inventing the classification it then checked. What is
 * bought instead is that a tagged contract cannot rot, and the floor below is what stops the tag
 * itself being deleted quietly.
 *
 * THE TAG IS A LINE COMMENT AND NOT A TSDOC TAG, which is a correction paid for once already.
 * `WAVE-1-2026-09-20-root-and-skeleton.md` section E measured that `@published-for` is not a legal
 * TSDoc tag and that the first one written produced a diagnostic, and this repository's goldens
 * refuse a warning inside them. `@sol-invariant` is a line comment for the same reason. So is this.
 *
 * THE SIX RULES.
 *   1. EVERY TAG LINE PARSES. `// @consumers <package> <path>`, two fields, nothing else. A
 *      malformed line is a declaration nobody can resolve, and silently skipping it would make a
 *      typo the quietest way to retire a consumer.
 *   2. EVERY NAMED PACKAGE IS A WORKSPACE AND HOLDS THE NAMED FILE. A row naming one package and a
 *      path inside another is a row somebody mis-typed, and it would otherwise resolve against the
 *      wrong tree and pass.
 *   3. EVERY NAMED FILE IS ON DISK. This is the rule that fires when a consumer is deleted.
 *   4. EVERY NAMED FILE IMPORTS THE CONTRACT'S ENTRY, read off the TypeScript token stream and
 *      never off a grep: a package name inside a comment or a string is not an import, and this
 *      file's own docblock names two of them. The entry is DERIVED, from the directory the module
 *      sits in through `entry-directories.json` and from that entry's key in `package.json`, so
 *      there is no second list of entries to drift.
 *   5. THE SUBJECT COUNT HAS A FLOOR, held in BOTH directions. A gate can be green over zero
 *      subjects, which this repository measured on 2026-11-11 of a guard whose page did not exist,
 *      and the whole point of this one is to notice an absence. Deleting the tag from the only
 *      contract that carries it would otherwise be the quietest possible way to pass.
 *   6. EVERY CONTRACT'S CONSUMER COUNT HAS ITS OWN FLOOR, also both ways, and THIS RULE WAS ADDED
 *      BY A MUTANT THAT SURVIVED. BND-02's own mutant is "delete the only consumer of the metering
 *      contract; the gate goes red", and rules 1 to 5 counted contract MODULES: with two rows on
 *      one module, deleting the row naming the only IMPLEMENTOR left the module tagged, the other
 *      row resolving, and every rule green. A count per contract is the shape `anchor-debt.json`
 *      and `contract-debt.json` already have, and it buys the same property: the list can only
 *      change in a diff that says so.
 *
 * WHAT IT CANNOT TELL. It resolves an import of the ENTRY and not a use of the contract's NAME, so
 * a consumer that keeps importing the entry for something else while dropping the rail is green.
 * Tightening it to the name was weighed and declined: a consumer may name the contract in a
 * `Pick<>` projection, in an `implements` clause or only in a type position, and a rule that
 * guessed which of those counts would be a rule whose failures are arguments. The honest bound is
 * that this holds the EDGE between the two packages, which is the thing that disappears when a
 * contract stops being used at all.
 *
 * Run:   node scripts/check-sol-contract-consumers.mjs
 * Suite: node scripts/check-sol-contract-consumers.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')
const KERNEL = 'packages/sol'
const TAG = '@consumers'

/** How many contract modules must carry the tag. Rule 5 holds it in both directions. */
export const CONTRACT_FLOOR = 1

/**
 * How many consumers each contract declares, held in BOTH directions by rule 6.
 *
 * WHY THIS EXISTS, AND IT IS A HOLE THIS GATE HAD AND A MUTANT FOUND. BND-02's own mutant is
 * "delete the only consumer of the metering contract; the gate goes red", and the first version of
 * this file counted contract MODULES rather than consumer ROWS. With two rows on one module,
 * deleting one left the module tagged, the other row resolving, and every rule green. The mutant
 * was planted on the row naming the only IMPLEMENTOR and it survived, which is the state the gate
 * was written to refuse arriving with the gate watching.
 *
 * It is a count and not a list of names, because the names are in the tag and a second copy of
 * them here would be two places to be wrong. What the number buys is the property every declared
 * list in this repository has: it can only change in a diff that says so. A consumer that
 * genuinely stops consuming lowers the floor in the same commit, and somebody reads the sentence.
 */
export const CONSUMER_FLOORS = {
  'src/metering/metering_rail.ts': 2,
}

/** One spelling for a path, so a row and a walked path compare on Windows too. */
const norm = (p) => String(p).split('\\').join('/')

/** Strip the comment banner `entry-directories.json` carries, which JSON does not admit. */
export function readEntryDirectories(source) {
  return JSON.parse(
    source
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('//'))
      .join('\n')
  )
}

/** Every `// @consumers ...` line of a source, with the line number for a message that locates it. */
export function tagLines(source) {
  const out = []
  const lines = source.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^\s*\/\/\s*@consumers\b(.*)$/.exec(lines[i])
    if (match) out.push({ line: i + 1, rest: match[1].trim() })
  }
  return out
}

/**
 * Every module specifier a source imports from, off the parse tree.
 *
 * `import`, `export ... from` and a string-literal dynamic `import()` all count, because all three
 * are an edge between two packages. A dynamic import with a computed specifier is not resolvable
 * and is not a specifier; `carry-readers.mjs` measured that refusing over one makes a reader
 * unusable, and the same applies here.
 */
export function specifiersOf(source, fileName = 'consumer.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true)
  const out = new Set()
  const walk = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      out.add(node.moduleSpecifier.text)
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      out.add(node.arguments[0].text)
    }
    ts.forEachChild(node, walk)
  }
  walk(sf)
  return out
}

/** Every `.ts` file under a directory, walked rather than listed. */
function walkTs(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const at = join(dir, name)
    if (statSync(at).isDirectory()) walkTs(at, out)
    else if (name.endsWith('.ts')) out.push(at)
  }
  return out
}

/**
 * The published entry a module's directory belongs to, as the specifier a consumer would write.
 *
 * Derived twice over and listed nowhere: `entry-directories.json` says which directories an entry
 * owns, and `package.json` says what that entry's key is. A module in a directory no entry owns has
 * no specifier, which rule 4 reports rather than guessing at.
 */
export function entrySpecifierFor(relModulePath, entries, packageName) {
  const dir = norm(relModulePath).split('/').slice(0, -1).join('/')
  for (const [key, owned] of Object.entries(entries)) {
    if (!owned.some((o) => norm(o) === dir)) continue
    return key === '.' ? packageName : `${packageName}/${key.replace(/^\.\//, '')}`
  }
  return undefined
}

/** The judgement, over an injected tree so the suite can plant a state the disk does not have. */
export function judge(tree) {
  const violations = []
  const contracts = []

  for (const [path, source] of Object.entries(tree.kernelSources)) {
    const tags = tagLines(source)
    if (tags.length === 0) continue

    const specifier = entrySpecifierFor(path, tree.entries, tree.kernelName)
    if (specifier === undefined) {
      violations.push(
        `${KERNEL}/${path}: carries ${TAG} and sits in a directory no published entry owns, so a consumer has no specifier to import it by`
      )
      continue
    }

    const rows = []
    for (const tag of tags) {
      const fields = tag.rest.split(/\s+/).filter(Boolean)
      if (fields.length !== 2) {
        violations.push(
          `${KERNEL}/${path}:${tag.line}: a ${TAG} line is "<package> <path>" and this one has ${fields.length} field(s)`
        )
        continue
      }
      rows.push({ line: tag.line, pkg: fields[0], file: norm(fields[1]) })
    }

    for (const row of rows) {
      const dir = tree.workspaces[row.pkg]
      if (dir === undefined) {
        violations.push(
          `${KERNEL}/${path}:${row.line}: names the package ${row.pkg}, which is not a workspace of this repository`
        )
        continue
      }
      if (!row.file.startsWith(`${norm(dir)}/`)) {
        violations.push(
          `${KERNEL}/${path}:${row.line}: names ${row.pkg} and the file ${row.file}, which is not inside ${dir}`
        )
        continue
      }
      const consumer = tree.consumerSources[row.file]
      if (consumer === undefined) {
        violations.push(
          `${KERNEL}/${path}:${row.line}: names ${row.file}, which is not on disk. The consumer went and the tag stayed`
        )
        continue
      }
      if (!specifiersOf(consumer, row.file).has(specifier)) {
        violations.push(
          `${KERNEL}/${path}:${row.line}: ${row.file} does not import ${specifier}, so the contract has lost this consumer`
        )
      }
    }

    if (rows.length === 0) {
      violations.push(
        `${KERNEL}/${path}: carries ${TAG} and names no consumer, which is the empty contract this gate exists for`
      )
    }

    const expected = (tree.consumerFloors ?? CONSUMER_FLOORS)[path]
    if (expected === undefined) {
      violations.push(
        `${KERNEL}/${path}: carries ${TAG} and has no CONSUMER_FLOORS row, so a consumer could leave it with nothing going red`
      )
    } else if (rows.length !== expected) {
      violations.push(
        `${KERNEL}/${path}: declares ${rows.length} consumer(s) and CONSUMER_FLOORS says ${expected}. A consumer that genuinely stopped consuming lowers the floor in the same diff, and one that disappeared by accident is this message`
      )
    }

    contracts.push({ path, specifier, rows: rows.length })
  }

  const floor = tree.floor ?? CONTRACT_FLOOR
  if (contracts.length !== floor) {
    violations.push(
      `${contracts.length} contract module(s) carry ${TAG} and CONTRACT_FLOOR is ${floor}: a contract joined or left without the diff saying so, and a gate green over zero subjects is the state this rule exists for`
    )
  }

  return { violations, contracts }
}

/** The real tree, read once. */
function readTree() {
  const root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const workspaces = {}
  for (const pattern of root.workspaces ?? []) {
    const base = pattern.replace(/\/\*$/, '')
    for (const name of existsSync(join(ROOT, base)) ? readdirSync(join(ROOT, base)) : []) {
      const manifest = join(ROOT, base, name, 'package.json')
      if (!existsSync(manifest)) continue
      workspaces[JSON.parse(readFileSync(manifest, 'utf8')).name] = `${base}/${name}`
    }
  }

  const kernelManifest = JSON.parse(readFileSync(join(ROOT, KERNEL, 'package.json'), 'utf8'))
  const entries = readEntryDirectories(
    readFileSync(join(ROOT, KERNEL, 'entry-directories.json'), 'utf8')
  ).entries

  const kernelSources = {}
  for (const abs of walkTs(join(ROOT, KERNEL, 'src'))) {
    kernelSources[norm(relative(join(ROOT, KERNEL), abs))] = readFileSync(abs, 'utf8')
  }

  const consumerSources = {}
  for (const dir of Object.values(workspaces)) {
    for (const sub of ['src', 'providers', 'bin']) {
      for (const abs of walkTs(join(ROOT, dir, sub))) {
        consumerSources[norm(relative(ROOT, abs))] = readFileSync(abs, 'utf8')
      }
    }
  }

  return { workspaces, entries, kernelName: kernelManifest.name, kernelSources, consumerSources }
}

/**
 * A tree that satisfies every rule, for the suite to break one piece at a time.
 *
 * It is a FIXTURE and not the real tree, so a case plants a state the disk does not have, which
 * `check-policy-matrix.mjs` and `check-config-has-reader.mjs` both take as the shape. The last
 * case is the real package, because a suite that only ever judges its own fixtures proves the
 * judgement is consistent and never that it is about this repository.
 */
function fixture(over = {}) {
  return {
    kernelName: '@k/sol',
    workspaces: { '@k/sol': 'packages/sol', '@k/engine': 'packages/engine' },
    entries: { '.': ['src'], './metering': ['src/metering'] },
    kernelSources: {
      'src/metering/rail.ts': '// @consumers @k/engine packages/engine/src/engine.ts\nexport interface R {}\n',
    },
    consumerSources: {
      'packages/engine/src/engine.ts': "import type { R } from '@k/sol/metering'\nexport class E {}\n",
    },
    floor: 1,
    consumerFloors: { 'src/metering/rail.ts': 1 },
    ...over,
  }
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok) => {
    cases += 1
    if (!ok) {
      failures += 1
      console.error(`  FAIL  ${name}`)
    }
  }
  const red = (tree, needle) => judge(tree).violations.some((v) => v.includes(needle))

  say('the clean fixture is clean', judge(fixture()).violations.length === 0)
  say('the clean fixture finds its one contract', judge(fixture()).contracts.length === 1)
  say(
    'the entry specifier is derived from the owning directory',
    judge(fixture()).contracts[0].specifier === '@k/sol/metering'
  )

  // Rule 1: the line parses.
  for (const [name, rest] of [
    ['one field', '@k/engine'],
    ['three fields', '@k/engine packages/engine/src/engine.ts why'],
    ['no fields', ''],
  ]) {
    say(
      `rule 1 refuses a tag line with ${name}`,
      red(
        fixture({
          kernelSources: {
            'src/metering/rail.ts': `// @consumers ${rest}\nexport interface R {}\n`,
          },
        }),
        'field(s)'
      )
    )
  }

  // Rule 2: the package is a workspace and holds the file.
  say(
    'rule 2 refuses a package that is not a workspace',
    red(
      fixture({
        kernelSources: {
          'src/metering/rail.ts': '// @consumers @k/nobody packages/engine/src/engine.ts\n',
        },
      }),
      'not a workspace'
    )
  )
  say(
    'rule 2 refuses a file outside the package it names',
    red(
      fixture({
        kernelSources: {
          'src/metering/rail.ts': '// @consumers @k/engine packages/sol/src/metering/rail.ts\n',
        },
      }),
      'which is not inside'
    )
  )

  // Rule 3: the file is on disk. This is the deleted-consumer case.
  say(
    'rule 3 refuses a consumer that is not on disk',
    red(fixture({ consumerSources: {} }), 'not on disk')
  )

  // Rule 4: the file imports the entry.
  say(
    'rule 4 refuses a consumer that stopped importing the entry',
    red(
      fixture({
        consumerSources: { 'packages/engine/src/engine.ts': 'export class E {}\n' },
      }),
      'does not import'
    )
  )
  say(
    'rule 4 accepts an export-from as an import',
    judge(
      fixture({
        consumerSources: {
          'packages/engine/src/engine.ts': "export { R } from '@k/sol/metering'\n",
        },
      })
    ).violations.length === 0
  )
  say(
    'rule 4 accepts a dynamic import with a literal specifier',
    judge(
      fixture({
        consumerSources: {
          'packages/engine/src/engine.ts':
            "export const f = async () => import('@k/sol/metering')\n",
        },
      })
    ).violations.length === 0
  )
  say(
    'rule 4 refuses the specifier inside a comment, which a grep would accept',
    red(
      fixture({
        consumerSources: {
          'packages/engine/src/engine.ts': "// we used to import '@k/sol/metering'\nexport class E {}\n",
        },
      }),
      'does not import'
    )
  )
  say(
    'rule 4 refuses the specifier inside a string, which a grep would accept too',
    red(
      fixture({
        consumerSources: {
          'packages/engine/src/engine.ts': "export const s = '@k/sol/metering'\n",
        },
      }),
      'does not import'
    )
  )
  say(
    'rule 4 refuses a near-miss specifier that only shares a prefix',
    red(
      fixture({
        consumerSources: {
          'packages/engine/src/engine.ts': "import type { R } from '@k/sol/metering-extra'\n",
        },
      }),
      'does not import'
    )
  )

  // The tag in a directory no entry owns.
  say(
    'a contract in an unowned directory is refused rather than guessed at',
    red(
      fixture({
        kernelSources: {
          'src/elsewhere/rail.ts': '// @consumers @k/engine packages/engine/src/engine.ts\n',
        },
      }),
      'no published entry owns'
    )
  )

  // Rule 5: the floor, both ways.
  say('rule 5 refuses a tree with no contract at all', red(fixture({ kernelSources: {} }), 'CONTRACT_FLOOR'))
  say(
    'rule 5 refuses a second contract that did not raise the floor',
    red(
      fixture({
        kernelSources: {
          'src/metering/rail.ts': '// @consumers @k/engine packages/engine/src/engine.ts\n',
          'src/metering/other.ts': '// @consumers @k/engine packages/engine/src/engine.ts\n',
        },
      }),
      'CONTRACT_FLOOR'
    )
  )
  say(
    'rule 5 passes when the second contract raised it',
    judge(
      fixture({
        floor: 2,
        consumerFloors: { 'src/metering/rail.ts': 1, 'src/metering/other.ts': 1 },
        kernelSources: {
          'src/metering/rail.ts': '// @consumers @k/engine packages/engine/src/engine.ts\n',
          'src/metering/other.ts': '// @consumers @k/engine packages/engine/src/engine.ts\n',
        },
      })
    ).violations.length === 0
  )

  // Rule 6: the consumer count per contract, which is the rule a surviving mutant bought.
  say(
    'rule 6 refuses one consumer of two disappearing',
    red(
      fixture({
        consumerFloors: { 'src/metering/rail.ts': 2 },
      }),
      'CONSUMER_FLOORS says 2'
    )
  )
  say(
    'rule 6 refuses a consumer joining without the floor saying so',
    red(
      fixture({
        kernelSources: {
          'src/metering/rail.ts': [
            '// @consumers @k/engine packages/engine/src/engine.ts',
            '// @consumers @k/engine packages/engine/src/second.ts',
            '',
          ].join('\n'),
        },
        consumerSources: {
          'packages/engine/src/engine.ts': "import type { R } from '@k/sol/metering'\n",
          'packages/engine/src/second.ts': "import type { R } from '@k/sol/metering'\n",
        },
      }),
      'CONSUMER_FLOORS says 1'
    )
  )
  say(
    'rule 6 refuses a contract with no floor row at all',
    red(fixture({ consumerFloors: {} }), 'no CONSUMER_FLOORS row')
  )

  // The readers, because a reader nobody tests is where the last two census defects lived.
  say('tagLines finds a tag with no leading space', tagLines('//@consumers a b\n').length === 1)
  say('tagLines finds an indented tag', tagLines('  // @consumers a b\n').length === 1)
  say('tagLines ignores the word in prose', tagLines(' * the @consumers tag\n').length === 0)
  say('tagLines reports the line number', tagLines('\n\n// @consumers a b\n')[0].line === 3)
  say(
    'readEntryDirectories strips the comment banner',
    readEntryDirectories('// a note\n{"entries":{".":["src"]}}\n').entries['.'][0] === 'src'
  )
  say(
    'entrySpecifierFor answers the root entry as the bare package name',
    entrySpecifierFor('src/thing.ts', { '.': ['src'] }, '@k/sol') === '@k/sol'
  )
  say(
    'entrySpecifierFor answers undefined for an unowned directory',
    entrySpecifierFor('src/elsewhere/x.ts', { '.': ['src'] }, '@k/sol') === undefined
  )
  say(
    'specifiersOf reads a plain import',
    specifiersOf("import x from 'a'\n").has('a')
  )

  // THE LAST CASE IS THE REAL PACKAGE. A suite over fixtures alone says the judgement is
  // consistent and never that it is about this repository.
  const real = judge(readTree())
  say('the real tree has no violation', real.violations.length === 0)
  say('the real tree carries the metering contract', real.contracts.some((c) => c.path.startsWith('src/metering/')))
  say(
    'the real metering contract publishes from /metering',
    real.contracts.every((c) => c.specifier.endsWith('/metering'))
  )

  console.log(`check-sol-contract-consumers --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-sol-contract-consumers: node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Needs >=24.2.0.`
    )
    process.exit(2)
  }

  if (process.argv.includes('--self-test')) process.exit(selfTest())

  const tree = readTree()
  const result = judge(tree)
  console.log(
    `contracts: ${result.contracts.length} module(s) carrying ${TAG}, ` +
      `${result.contracts.reduce((n, c) => n + c.rows, 0)} consumer row(s) resolved against ` +
      `${Object.keys(tree.workspaces).length} workspace(s)`
  )
  for (const contract of result.contracts) {
    console.log(
      `  ${contract.path} published as ${contract.specifier}, ${contract.rows} consumer(s)`
    )
  }
  for (const violation of result.violations) console.error(`VIOLATION  ${violation}`)
  if (result.violations.length > 0) {
    console.error(`check-sol-contract-consumers: ${result.violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-sol-contract-consumers: every declared consumer is a real file in a real workspace that still imports the contract'
  )
}
