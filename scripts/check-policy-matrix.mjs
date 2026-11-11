/**
 * CTR-04's gate: an optional peer cannot become optional without somebody writing down what its
 * absence means, and the writing down is held against the disk rather than trusted.
 *
 * WHAT THIS GATE IS NOT, and measuring it first is the reason it is worth more than the one rule it
 * was specified as. `12-contracts.md`'s CTR-08 says this script "gains one narrow rule, that a matrix
 * row's posture cell is a member of the array, which is all a derivation over that column can
 * honestly buy". That sentence is about the POSTURE COLUMN and it is true of it. But the script it
 * was to be added to does not exist in this repository, so CTR-04 writes the whole thing, and the
 * other three artefacts CTR-04's statement names are all on disk and all machine-readable: the
 * contracts, the adapters, and `peerDependenciesMeta`. Holding the matrix against those is the rule
 * that catches CTR-04's actual risk, which is a FIFTH optional peer arriving with no posture written
 * anywhere.
 *
 * TWO THINGS CTR-04 AND BND-03 NAME THAT ARE NOT HERE, declared rather than quietly reinterpreted.
 *   1. `docs/architecture.md` DOES NOT EXIST. Both blocks put the policy matrix there. The matrix
 *      that exists is section 4 of `12-contracts.md`, which is where every posture argument already
 *      lives and what edit 2.3 rewrote into bare members on 2026-11-10 so that a membership rule
 *      would have something to check. This gate reads that one and names it in every message, so a
 *      reader is never left wondering which document was judged.
 *   2. BND-03's `whenAbsent` FIELD NOW EXISTS, and rules 6 to 8 are the half that waited for it.
 *      This paragraph used to read that there were no capability declarations under `src/` at all,
 *      that `whenAbsent` appeared nowhere, and that the capability half waited for
 *      `02-boundary.md`'s wave. `14-metering.md`'s MTR-05 landed it on 2026-11-11: the field is on
 *      `CapabilityRequirement` in `src/plugin/`, `/metering` declares `METERING_CAPABILITY` with
 *      `fail-closed`, the quotas satellite provides the capability and the AI satellite resolves it
 *      through `requireCapability`, which is the path that throws. The subject is one requirement.
 *
 * WHY THERE IS NO `whenAbsent` CONSTANT PER CONTRACT, which was the obvious shape and is the wrong
 * one. A posture could be declared in each contract module as an exported value and held against the
 * matrix cell. Measured: nothing would read it. Each adapter's degraded behaviour is a different code
 * PATH, not a branch on a configured posture, so the cache degrades by building an L1 and announcing,
 * the breaker by counting consecutive failures and the queue by throwing, and none of them consults a
 * value. A constant whose only reader is this gate is the R4 shape `01-diagnosis.md` is named after,
 * resolved and declared and read by nobody, and `check-config-has-reader.mjs` already states the
 * doctrine that a guard reading something is not a reader. So the posture stays prose in the Why
 * column and a bare member in the posture cell, and what this gate holds is the mapping that can be
 * derived from code that does real work.
 *
 * THE EIGHT RULES, all over the parse tree or over parsed JSON, never over a grep, because the matrix
 * quotes contract names and this file's own docblock names the forbidden states in prose.
 *   1. EVERY POSTURE CELL IS A MEMBER OF `FAILURE_POLICIES`. CTR-08's narrow rule, read out of
 *      `src/contracts/failure_policy.ts` rather than listed here, so a fourth posture is admitted
 *      with no edit to this file. Note that enlarging the array can only WIDEN what a row may say,
 *      so growing it never turns this rule red, which is what CTR-08's second mutant asserts.
 *   2. EVERY ROW NAMES A REAL CONTRACT. The name in the first column is an exported interface of
 *      exactly one module under `src/contracts/`, and that module is not the vocabulary.
 *   3. EVERY CONTRACT HAS EXACTLY ONE ROW, which is the reverse of rule 2 and the direction CTR-04's
 *      own mutant plants: "add a fifth contract with no matrix row". A module under `src/contracts/`
 *      with no row is a contract whose degraded behaviour nobody wrote down.
 *   4. EVERY CONTRACT HAS EXACTLY ONE ADAPTER AND EVERY ADAPTER ONE CONTRACT, held both ways off the
 *      imports rather than off the filenames. `breaker_opossum.ts` is named for its library, and a
 *      rule that read the name would pass a file renamed to lie; what it imports from
 *      `../contracts/` is what cannot lie.
 *   5. EVERY OPTIONAL PEER IS SOME ADAPTER'S LIBRARY, or is declared below with a reason. This is the
 *      rule that catches the fifth peer, and it is held in both directions, so a declared exception
 *      that has since acquired an adapter is red too and the list only shrinks.
 *   6. EVERY CAPABILITY REQUIREMENT HAS A ROW IN TABLE 4a, which is BND-03's own mutant: "declare a
 *      capability with no matrix row". Read off the parse tree as an exported object literal
 *      carrying a `name` and a `whenAbsent`, so the spelling of the `satisfies` clause is not what
 *      the rule depends on.
 *   7. EVERY ROW IN 4a NAMES A REQUIREMENT, which is rule 6 reversed and the direction that catches
 *      a posture nobody can take. `12-contracts.md` section 4 already refused a row of that kind
 *      once, for `shared-only`, on the ground that it "would describe a posture no code can take,
 *      which is the one thing `CLAUDE.md` forbids outright".
 *   8. THE POSTURE IN THE CODE AND THE POSTURE IN THE ROW ARE THE SAME MEMBER, both of them read
 *      rather than asserted. BND-03 asks only for a row to EXIST, and holding the two values equal
 *      is strictly stronger and costs nothing, because both are machine-readable: the document
 *      cannot drift from the declaration while saying it describes it. It also subsumes the
 *      membership check for this table, since a value that is not a member cannot equal one that is.
 *
 * WHAT IT CANNOT DO. It cannot tell whether the posture a cell names is the posture the adapter
 * actually takes. That claim is prose plus a spec per adapter, and the honest bound is that this gate
 * holds the SHAPE of the policy, which is that every optional library has exactly one contract, one
 * adapter and one written posture drawn from the closed vocabulary. Rule 5 also cannot see a library
 * a host loads itself, which is CTR-01's subject and not this one.
 *
 * Run:   node scripts/check-policy-matrix.mjs
 * Suite: node scripts/check-policy-matrix.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = join(import.meta.dirname, '..')

/** The document that actually holds the matrix, since `docs/architecture.md` is not in this tree. */
const MATRIX_DOC = 'design/sol-build/12-contracts.md'

/** The heading the matrix sits under, and the first column's header, which pins the right table. */
const MATRIX_SECTION = '## 4. The four postures'
const MATRIX_FIRST_COLUMN = 'Contract'
const CAPABILITY_SECTION = '### 4a. The capability postures'
const CAPABILITY_FIRST_COLUMN = 'Capability'
const SOL_SRC = 'packages/sol/src'

/**
 * How many capability requirements `src/` must declare, held as a FLOOR by `main()`.
 *
 * Rules 6 to 8 default their inputs to empty so the suite can drive them one at a time, and that
 * same default is how a gate comes to report success over zero subjects. One requirement exists:
 * `METERING_CAPABILITY`. If the walk finds none, either MTR-05's declaration has gone or the reader
 * has stopped recognising its shape, and both of those are findings rather than clean runs.
 */
export const REQUIREMENT_FLOOR = 1

const CONTRACTS_DIR = 'packages/sol/src/contracts'
const ADAPTERS_DIR = 'packages/sol/src/adapters'
const PACKAGE_JSON = 'packages/sol/package.json'
const VOCABULARY = 'failure_policy.ts'

/**
 * Optional peers with no posture row, each with the reason there is nothing for a row to say.
 *
 * A row describes what happens to a CONTRACT when its library is absent. A peer that backs no
 * contract has no such answer, and folding it into some row anyway would be writing a posture
 * nobody implements. Held in both directions by rule 5, so this list only shrinks.
 */
const PEERS_WITHOUT_A_POSTURE = {
  '@adonisjs/queue':
    "optional for the PACKAGE and required for the `/jobs` ENTRY, which is the fact CTR-01's scan measured on its first real run and which `peerDependenciesMeta` cannot express: four modules do `class X extends Job<...>`, and a base class cannot arrive through a lazy import. Its absence does not degrade a contract, it removes an entry, so there is no posture to declare. It is in that gate's LAZY_EXCEPTIONS for the same measurement",
}

const parse = (path, source) =>
  ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

/** Every `.ts` file directly inside a directory. Neither subject directory has subdirectories. */
export function modulesIn(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts'))
    .map((e) => e.name)
    .sort()
}

/**
 * The matrix, as `{ contract, posture }` rows read off the one table under section 4.
 *
 * Returns undefined when the section or its table is not where this gate expects it, which `main`
 * turns into a refusal: a gate whose subject moved must say so rather than report zero rows clean.
 */
export function readMatrix(source) {
  const start = source.indexOf(MATRIX_SECTION)
  if (start === -1) return undefined
  const after = source.slice(start + MATRIX_SECTION.length)
  const nextHeading = after.search(/\n## /)
  const section = nextHeading === -1 ? after : after.slice(0, nextHeading)

  const lines = section.split('\n')
  const headerAt = lines.findIndex(
    (line) => line.startsWith('|') && line.includes(MATRIX_FIRST_COLUMN)
  )
  if (headerAt === -1) return undefined
  const rows = []
  // The row after the header is the alignment row, so reading starts two lines down and stops at
  // the first line that is not a table row.
  for (const line of lines.slice(headerAt + 2)) {
    if (!line.startsWith('|')) break
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    if (cells.length < 3) return undefined
    const contract = /^`([^`]+)`$/.exec(cells[0])
    const posture = /^`([^`]+)`$/.exec(cells[2])
    rows.push({
      contract: contract ? contract[1] : cells[0],
      contractIsCode: contract !== null,
      posture: posture ? posture[1] : cells[2],
      postureIsCode: posture !== null,
    })
  }
  return rows.length === 0 ? undefined : rows
}

/**
 * Table 4a, the capability postures, read with its OWN first column.
 *
 * It is a second table rather than rows in the first, and the reason is in the document beside it:
 * rule 2 requires a row's first column to name an exported interface of exactly one module under
 * `src/contracts/`, because that table is about optional PEERS and their adapters. A capability's
 * absence is a package the host did not install, which has no adapter and no library, so a row for
 * one up there is red on a rule that is correct. Keying each reader on its own column is what keeps
 * either rule from reaching the other's subject.
 */
export function readCapabilityMatrix(source) {
  const start = source.indexOf(CAPABILITY_SECTION)
  if (start === -1) return undefined
  const after = source.slice(start + CAPABILITY_SECTION.length)
  const nextHeading = after.search(/\n#{2,3} /)
  const section = nextHeading === -1 ? after : after.slice(0, nextHeading)

  const lines = section.split('\n')
  const headerAt = lines.findIndex(
    (line) => line.startsWith('|') && line.includes(CAPABILITY_FIRST_COLUMN)
  )
  if (headerAt === -1) return undefined
  const rows = []
  for (const line of lines.slice(headerAt + 2)) {
    if (!line.startsWith('|')) break
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    if (cells.length < 3) return undefined
    const capability = /^`([^`]+)`$/.exec(cells[0])
    const posture = /^`([^`]+)`$/.exec(cells[2])
    rows.push({
      capability: capability ? capability[1] : cells[0],
      capabilityIsCode: capability !== null,
      posture: posture ? posture[1] : cells[2],
      postureIsCode: posture !== null,
    })
  }
  return rows.length === 0 ? undefined : rows
}

/**
 * Every capability requirement declared under `src/`, as `{ module, name, whenAbsent }`.
 *
 * It looks for an EXPORTED const whose initializer is an object literal carrying a string `name`
 * and a string `whenAbsent`, and it unwraps `as const` and `satisfies` on the way in. What it
 * deliberately does not do is match the type annotation: `METERING_CAPABILITY` is written
 * `as const satisfies CapabilityRequirement<'metering'>` because an annotation would widen the
 * posture and lose the overload, and a rule that keyed on the annotation would have had nothing to
 * read. The SHAPE is what this gate can see, so the shape is what it reads.
 */
export function readRequirements(sources) {
  const out = []
  for (const [path, source] of sources) {
    const file = parse(path, source)
    const visit = (node) => {
      if (ts.isVariableStatement(node)) {
        const exported = (node.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        if (exported) {
          for (const decl of node.declarationList.declarations) {
            let init = decl.initializer
            while (init && (ts.isAsExpression(init) || ts.isSatisfiesExpression(init))) {
              init = init.expression
            }
            if (!init || !ts.isObjectLiteralExpression(init)) continue
            const field = (key) => {
              for (const prop of init.properties) {
                if (!ts.isPropertyAssignment(prop)) continue
                const named = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
                if (!named || prop.name.text !== key) continue
                if (ts.isStringLiteral(prop.initializer)) return prop.initializer.text
              }
              return undefined
            }
            const name = field('name')
            const whenAbsent = field('whenAbsent')
            if (name !== undefined && whenAbsent !== undefined) {
              out.push({ module: path, name, whenAbsent })
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    ts.forEachChild(file, visit)
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Every `.ts` source under a directory, keyed by its workspace-relative path.
 *
 * Recursive, unlike `readDir`, which was enough while every subject of this gate sat one directory
 * deep. A capability requirement may be declared by any entry that owns a contract, so the subject
 * is the whole of `src/` and is walked rather than listed.
 */
export function sourcesUnder(abs, rel, out = new Map()) {
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    if (entry.isDirectory()) sourcesUnder(join(abs, entry.name), `${rel}/${entry.name}`, out)
    else if (entry.name.endsWith('.ts')) {
      out.set(`${rel}/${entry.name}`, readFileSync(join(abs, entry.name), 'utf8'))
    }
  }
  return out
}

/** The posture members, read out of the array rather than listed, as `readPostures` does elsewhere. */
export function readPostures(source) {
  const file = parse(VOCABULARY, source)
  let found
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'FAILURE_POLICIES'
    ) {
      let init = node.initializer
      if (init && ts.isAsExpression(init)) init = init.expression
      if (init && ts.isArrayLiteralExpression(init)) {
        const members = init.elements.filter(ts.isStringLiteral).map((x) => x.text)
        if (members.length === init.elements.length && members.length > 0) found = members
      }
      return
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/** The exported interface and type-alias names a contract module declares. */
export function declaredNames(path, source) {
  const file = parse(path, source)
  const names = []
  for (const node of file.statements) {
    if (!ts.isInterfaceDeclaration(node) && !ts.isTypeAliasDeclaration(node)) continue
    if (!(node.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue
    names.push(node.name.text)
  }
  return names
}

/**
 * What an adapter imports: the contract modules it reaches, and the third-party packages it loads.
 *
 * Static and dynamic both, because CTR-01's sixth rule requires an OPTIONAL peer to arrive through a
 * lazy `import()`, so for three of the four adapters the library is only ever a call expression. A
 * reader that looked at import declarations alone would see no library at all in those three.
 */
export function readAdapter(path, source) {
  const file = parse(path, source)
  const contracts = new Set()
  const libraries = new Set()
  const take = (specifier) => {
    const contract = /^\.\.\/contracts\/([A-Za-z0-9_]+)\.js$/.exec(specifier)
    if (contract) {
      contracts.add(`${contract[1]}.ts`)
      return
    }
    if (specifier.startsWith('.') || specifier.startsWith('node:')) return
    libraries.add(specifier)
  }
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      take(node.moduleSpecifier.text)
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      take(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return { contracts: [...contracts], libraries: [...libraries] }
}

/** The optional peers, from the parsed manifest. */
export function optionalPeers(manifest) {
  const meta = manifest.peerDependenciesMeta ?? {}
  return Object.keys(meta)
    .filter((name) => meta[name]?.optional === true)
    .sort()
}

/**
 * The eight rules over already-read inputs, so every case below drives the real judgement.
 *
 * `contracts` and `adapters` are maps of file name to source, `matrix` is `readMatrix`'s output,
 * `postures` a Set, and `peers` the optional list.
 */
export function check({
  matrix,
  postures,
  contracts,
  adapters,
  peers,
  exceptions,
  capabilityMatrix = [],
  requirements = [],
}) {
  const violations = []

  // --- rule 1: the posture column -------------------------------------------------------------
  for (const row of matrix) {
    if (!row.postureIsCode) {
      violations.push(
        `rule 1  ${MATRIX_DOC}  the posture cell of row \`${row.contract}\` is not a bare member in a code span, so no membership rule can read it. Edit 2.3 of CTR-08 is what put the prose in the Why column`
      )
      continue
    }
    if (!postures.has(row.posture)) {
      violations.push(
        `rule 1  ${MATRIX_DOC}  row \`${row.contract}\` declares the posture \`${row.posture}\`, which is not a member of FAILURE_POLICIES (${[...postures].join(', ')})`
      )
    }
  }

  // --- rules 2 and 3: the rows against the contracts -------------------------------------------
  const moduleOf = new Map()
  for (const [name, source] of contracts) {
    if (name === VOCABULARY) continue
    for (const declared of declaredNames(name, source)) {
      if (!moduleOf.has(declared)) moduleOf.set(declared, [])
      moduleOf.get(declared).push(name)
    }
  }
  const rowedModule = new Map()
  for (const row of matrix) {
    if (!row.contractIsCode) {
      violations.push(
        `rule 2  ${MATRIX_DOC}  the contract cell \`${row.contract}\` is not a code span, so it names no declaration this gate can resolve`
      )
      continue
    }
    const homes = moduleOf.get(row.contract) ?? []
    if (homes.length === 0) {
      violations.push(
        `rule 2  ${MATRIX_DOC}  row \`${row.contract}\` names no exported declaration of any module under ${CONTRACTS_DIR} (the vocabulary module ${VOCABULARY} is excluded on purpose)`
      )
      continue
    }
    if (homes.length > 1) {
      violations.push(
        `rule 2  ${CONTRACTS_DIR}  \`${row.contract}\` is declared by ${homes.length} modules (${homes.join(', ')}), so the row does not say which contract it is about`
      )
      continue
    }
    const home = homes[0]
    if (rowedModule.has(home)) {
      violations.push(
        `rule 3  ${MATRIX_DOC}  ${home} has two rows, \`${rowedModule.get(home)}\` and \`${row.contract}\`, so one contract declares two postures`
      )
      continue
    }
    rowedModule.set(home, row.contract)
  }
  for (const [name] of contracts) {
    if (name === VOCABULARY) continue
    if (!rowedModule.has(name)) {
      violations.push(
        `rule 3  ${MATRIX_DOC}  ${CONTRACTS_DIR}/${name} has no row, so there is a contract whose behaviour without its library nobody has written down. This is CTR-04's own mutant`
      )
    }
  }

  // --- rule 4: the adapters --------------------------------------------------------------------
  const adapterOf = new Map()
  for (const [name, source] of adapters) {
    const { contracts: reached } = readAdapter(name, source)
    if (reached.length !== 1) {
      violations.push(
        `rule 4  ${ADAPTERS_DIR}/${name} imports ${reached.length} contract module(s) (${reached.join(', ') || 'none'}), and an adapter implements exactly one contract`
      )
      continue
    }
    const home = reached[0]
    if (adapterOf.has(home)) {
      violations.push(
        `rule 4  ${ADAPTERS_DIR}  ${home} has two adapters, ${adapterOf.get(home)} and ${name}, so one contract has two libraries and one posture`
      )
      continue
    }
    adapterOf.set(home, name)
  }
  for (const [home, contract] of rowedModule) {
    if (!adapterOf.has(home)) {
      violations.push(
        `rule 4  ${ADAPTERS_DIR}  the contract \`${contract}\` has a posture row and no adapter, so the row describes the absence of a library nothing here loads`
      )
    }
  }

  // --- rules 6, 7 and 8: the capability half ---------------------------------------------------
  const rowFor = new Map()
  for (const row of capabilityMatrix) {
    if (!row.capabilityIsCode) {
      violations.push(
        `rule 7  ${MATRIX_DOC}  the capability cell \`${row.capability}\` of table 4a is not a code span, so it names no declaration this gate can resolve`
      )
      continue
    }
    if (rowFor.has(row.capability)) {
      violations.push(
        `rule 7  ${MATRIX_DOC}  table 4a has two rows for \`${row.capability}\`, so two postures answer for one capability`
      )
      continue
    }
    rowFor.set(row.capability, row)
  }

  const declaredFor = new Map()
  for (const requirement of requirements) {
    if (declaredFor.has(requirement.name)) {
      violations.push(
        `rule 6  ${SOL_SRC}  \`${requirement.name}\` is declared by ${declaredFor.get(requirement.name).module} and by ${requirement.module}, so two postures answer for one capability`
      )
      continue
    }
    declaredFor.set(requirement.name, requirement)

    const row = rowFor.get(requirement.name)
    if (row === undefined) {
      violations.push(
        `rule 6  ${MATRIX_DOC}  ${requirement.module} declares the \`${requirement.name}\` capability and table 4a has no row for it, so nobody wrote down what its absence means. This is BND-03's own mutant`
      )
      continue
    }
    if (!row.postureIsCode) {
      violations.push(
        `rule 8  ${MATRIX_DOC}  the posture cell of table 4a's \`${row.capability}\` row is not a bare member in a code span, so no rule can read it`
      )
      continue
    }
    if (!postures.has(row.posture)) {
      violations.push(
        `rule 8  ${MATRIX_DOC}  table 4a's \`${row.capability}\` row declares the posture \`${row.posture}\`, which is not a member of FAILURE_POLICIES (${[...postures].join(', ')})`
      )
      continue
    }
    if (row.posture !== requirement.whenAbsent) {
      violations.push(
        `rule 8  \`${requirement.name}\` declares \`${requirement.whenAbsent}\` in ${requirement.module} and table 4a says \`${row.posture}\`, so the document describes a posture the code does not take`
      )
    }
  }

  for (const [capability, row] of rowFor) {
    if (declaredFor.has(capability)) continue
    violations.push(
      `rule 7  ${MATRIX_DOC}  table 4a has a row for \`${row.capability}\` and nothing under ${SOL_SRC} declares that requirement, so the row describes a posture no code can take`
    )
  }

  // --- rule 5: the optional peers --------------------------------------------------------------
  const libraryOf = new Map()
  for (const [name, source] of adapters) {
    for (const library of readAdapter(name, source).libraries) {
      if (!libraryOf.has(library)) libraryOf.set(library, [])
      libraryOf.get(library).push(name)
    }
  }
  for (const peer of peers) {
    const loaders = libraryOf.get(peer) ?? []
    const declared = Object.hasOwn(exceptions, peer)
    if (loaders.length === 0 && !declared) {
      violations.push(
        `rule 5  ${PACKAGE_JSON}  \`${peer}\` is an optional peer and no adapter loads it, so nothing says what its absence means. Give it a contract, an adapter and a row, or declare it in PEERS_WITHOUT_A_POSTURE with the reason there is no posture`
      )
      continue
    }
    if (loaders.length > 0 && declared) {
      violations.push(
        `rule 5  \`${peer}\` is declared in PEERS_WITHOUT_A_POSTURE and ${loaders.join(', ')} loads it now, so the exception has a posture to declare and the declaration must go`
      )
      continue
    }
    if (loaders.length > 1) {
      violations.push(
        `rule 5  ${ADAPTERS_DIR}  \`${peer}\` is loaded by ${loaders.join(', ')}, so two postures answer for one library`
      )
      continue
    }
    if (loaders.length === 1 && !adapterIsRowed(loaders[0], adapters, rowedModule)) {
      violations.push(
        `rule 5  \`${peer}\` is loaded by ${loaders[0]}, whose contract has no posture row, so the peer is optional with nothing written about its absence`
      )
    }
  }
  for (const peer of Object.keys(exceptions)) {
    if (!peers.includes(peer)) {
      violations.push(
        `rule 5  \`${peer}\` is declared in PEERS_WITHOUT_A_POSTURE and is not an optional peer any more, so the declaration answers for nothing`
      )
    }
  }

  return { violations, rows: matrix.length, peers: peers.length }
}

/** Whether the contract an adapter implements carries a posture row. */
function adapterIsRowed(adapter, adapters, rowedModule) {
  const source = adapters.get(adapter)
  if (source === undefined) return false
  const { contracts: reached } = readAdapter(adapter, source)
  return reached.length === 1 && rowedModule.has(reached[0])
}

function readDir(dir) {
  return new Map(
    modulesIn(join(ROOT, dir)).map((name) => [name, readFileSync(join(ROOT, dir, name), 'utf8')])
  )
}

function main() {
  for (const needed of [MATRIX_DOC, PACKAGE_JSON, CONTRACTS_DIR, ADAPTERS_DIR]) {
    if (!existsSync(join(ROOT, needed))) {
      console.error(`check-policy-matrix: refusing, ${needed} is not there, so there is nothing to judge`)
      process.exit(2)
    }
  }
  const matrix = readMatrix(readFileSync(join(ROOT, MATRIX_DOC), 'utf8'))
  if (matrix === undefined) {
    console.error(
      `check-policy-matrix: refusing, the table under "${MATRIX_SECTION}" of ${MATRIX_DOC} could not be read. ` +
        'Reporting no rows as a clean run is the shape this bundle is named after.'
    )
    process.exit(2)
  }
  const contracts = readDir(CONTRACTS_DIR)
  const vocabulary = contracts.get(VOCABULARY)
  const postures = vocabulary === undefined ? undefined : readPostures(vocabulary)
  if (postures === undefined) {
    console.error(
      `check-policy-matrix: refusing, FAILURE_POLICIES could not be read from ${CONTRACTS_DIR}/${VOCABULARY}, so rule 1 has no subject`
    )
    process.exit(2)
  }
  const capabilityMatrix = readCapabilityMatrix(readFileSync(join(ROOT, MATRIX_DOC), 'utf8'))
  if (capabilityMatrix === undefined) {
    console.error(
      `check-policy-matrix: refusing, the table under "${CAPABILITY_SECTION}" of ${MATRIX_DOC} could not be read, ` +
        'so rules 6 to 8 have no subject. Reporting that as a clean run is the shape this bundle is named after.'
    )
    process.exit(2)
  }
  const requirements = readRequirements(sourcesUnder(join(ROOT, SOL_SRC), SOL_SRC))
  if (requirements.length < REQUIREMENT_FLOOR) {
    console.error(
      `check-policy-matrix: refusing, ${requirements.length} capability requirement(s) found under ${SOL_SRC} ` +
        `and REQUIREMENT_FLOOR is ${REQUIREMENT_FLOOR}. Either the declaration has gone or the reader has stopped ` +
        'recognising its shape, and reporting either as clean is what this refusal exists for.'
    )
    process.exit(2)
  }
  const manifest = JSON.parse(readFileSync(join(ROOT, PACKAGE_JSON), 'utf8'))
  const result = check({
    matrix,
    postures: new Set(postures),
    contracts,
    adapters: readDir(ADAPTERS_DIR),
    peers: optionalPeers(manifest),
    exceptions: PEERS_WITHOUT_A_POSTURE,
    capabilityMatrix,
    requirements,
  })
  console.log(
    `${MATRIX_DOC}: ${result.rows} posture row(s) over ${contracts.size - 1} contract(s) and ` +
      `${modulesIn(join(ROOT, ADAPTERS_DIR)).length} adapter(s), ${result.peers} optional peer(s), ` +
      `${Object.keys(PEERS_WITHOUT_A_POSTURE).length} declared exception(s), ${postures.length} posture(s) read from the array`
  )
  console.log(
    `  table 4a: ${capabilityMatrix.length} capability row(s) against ${requirements.length} requirement(s) ` +
      `declared under ${SOL_SRC} (${requirements.map((r) => `${r.name}=${r.whenAbsent}`).join(', ')})`
  )
  for (const line of result.violations) console.log(`VIOLACION  ${line}`)
  if (result.violations.length > 0) {
    console.log(`check-policy-matrix: ${result.violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-policy-matrix: every optional peer has one contract, one adapter and one written posture, ' +
      'and every capability requirement declares the posture its row says it does'
  )
}

// ---------------------------------------------------------------------------------------------
// The suite.
// ---------------------------------------------------------------------------------------------

function selfTest() {
  let passed = 0
  let failed = 0
  const ok = (name, condition) => {
    if (condition) passed++
    else {
      failed++
      console.log(`FALLO  ${name}`)
    }
  }
  const fires = (result, rule) => result.violations.some((x) => x.startsWith(rule))
  const POSTURES = new Set(['fail-closed', 'fail-open', 'fail-open-announced'])

  const doc = (rows) =>
    `# x\n\n${MATRIX_SECTION}\n\nprose\n\n| ${MATRIX_FIRST_COLUMN} | Without the peer | Posture | Why |\n|---|---|---|---|\n${rows}\n\nmore prose\n\n## 5. Next\n`

  /** A world where one contract, one adapter, one row and one peer all agree. */
  const world = (over = {}) => ({
    matrix: readMatrix(doc('| `TenantThing` | gone | `fail-open` | because |')),
    postures: POSTURES,
    contracts: new Map([
      ['thing.ts', 'export interface TenantThing { a(): void }'],
      [VOCABULARY, "export const FAILURE_POLICIES = ['fail-closed', 'fail-open'] as const"],
    ]),
    adapters: new Map([
      ['thing_lib.ts', "import type { TenantThing } from '../contracts/thing.js'\nconst x = () => import('lib')"],
    ]),
    peers: ['lib'],
    exceptions: {},
    ...over,
  })

  // --- readMatrix -----------------------------------------------------------------------------
  ok('readMatrix: one row comes back', readMatrix(doc('| `A` | x | `fail-open` | y |'))?.length === 1)
  ok(
    'readMatrix: two rows come back in order',
    readMatrix(doc('| `A` | x | `fail-open` | y |\n| `B` | x | `fail-closed` | y |'))?.[1]
      ?.contract === 'B'
  )
  ok(
    'readMatrix: the backticks are stripped from both cells',
    readMatrix(doc('| `A` | x | `fail-open` | y |'))?.[0]?.posture === 'fail-open'
  )
  ok(
    'readMatrix: a cell with no code span is reported as such rather than guessed',
    readMatrix(doc('| A | x | **fail-open** | y |'))?.[0]?.postureIsCode === false
  )
  ok(
    'readMatrix: the table stops at the first non-row line',
    readMatrix(doc('| `A` | x | `fail-open` | y |\n\n| `B` | x | `fail-closed` | y |'))?.length === 1
  )
  ok(
    'readMatrix: a table in a LATER section is not read',
    readMatrix(
      `${MATRIX_SECTION}\n\nno table here\n\n## 5. Other\n\n| ${MATRIX_FIRST_COLUMN} | a | b | c |\n|---|---|---|---|\n| \`A\` | x | \`fail-open\` | y |\n`
    ) === undefined
  )
  ok('readMatrix: a missing section refuses', readMatrix('# x\n\n## 9. Elsewhere\n') === undefined)
  ok(
    'readMatrix: a section with no table refuses',
    readMatrix(`${MATRIX_SECTION}\n\njust prose\n`) === undefined
  )

  // --- readPostures ---------------------------------------------------------------------------
  ok(
    'readPostures: the members come off the array',
    readPostures("export const FAILURE_POLICIES = ['a', 'b'] as const")?.length === 2
  )
  ok('readPostures: a renamed array is unreadable', readPostures("export const P = ['a'] as const") === undefined)

  // --- declaredNames --------------------------------------------------------------------------
  ok(
    'declaredNames: an exported interface is declared',
    declaredNames('x.ts', 'export interface TenantThing {}').includes('TenantThing')
  )
  ok(
    'declaredNames: an exported type alias counts too',
    declaredNames('x.ts', "export type TenantThing = 'a'").includes('TenantThing')
  )
  ok(
    'declaredNames: a NON-exported interface does not',
    declaredNames('x.ts', 'interface TenantThing {}').length === 0
  )
  ok(
    'declaredNames: a name in a comment is invisible',
    declaredNames('x.ts', '// export interface TenantGhost {}\nexport interface TenantThing {}').length === 1
  )

  // --- readAdapter ----------------------------------------------------------------------------
  const ad = (src) => readAdapter('a.ts', src)
  ok(
    'readAdapter: a static type import of a contract is reached',
    ad("import type { TenantThing } from '../contracts/thing.js'").contracts[0] === 'thing.ts'
  )
  ok(
    'readAdapter: a LAZY library import is a library, which three of four adapters need',
    ad("const f = () => import('opossum')").libraries[0] === 'opossum'
  )
  ok(
    'readAdapter: a static library import is one too',
    ad("import type X from 'opossum'").libraries[0] === 'opossum'
  )
  ok(
    'readAdapter: a relative non-contract import is neither',
    ad("import { getConfig } from '../config.js'").libraries.length === 0 &&
      ad("import { getConfig } from '../config.js'").contracts.length === 0
  )
  ok(
    'readAdapter: a `node:` builtin is not a library, which is the tracer row',
    ad("import dc from 'node:diagnostics_channel'").libraries.length === 0
  )
  ok(
    'readAdapter: a scoped package is a library',
    ad("const f = () => import('@adonisjs/queue')").libraries[0] === '@adonisjs/queue'
  )
  ok(
    'readAdapter: an import named in a STRING is invisible',
    ad("const why = \"import('opossum')\"").libraries.length === 0
  )
  ok(
    'readAdapter: two contract modules are both reported, so rule 4 can refuse',
    ad(
      "import type { A } from '../contracts/one.js'\nimport type { B } from '../contracts/two.js'"
    ).contracts.length === 2
  )

  // --- optionalPeers --------------------------------------------------------------------------
  ok(
    'optionalPeers: only the optional ones come back',
    JSON.stringify(
      optionalPeers({ peerDependenciesMeta: { a: { optional: true }, b: { optional: false }, c: {} } })
    ) === JSON.stringify(['a'])
  )
  ok('optionalPeers: no meta at all is no optional peers', optionalPeers({}).length === 0)

  // --- the coherent world -----------------------------------------------------------------------
  ok('null mutant: a coherent world is clean', check(world()).violations.length === 0)

  // --- rule 1 ---------------------------------------------------------------------------------
  ok(
    'rule 1: a posture the array does not contain fires',
    fires(
      check(world({ matrix: readMatrix(doc('| `TenantThing` | gone | `fail-sideways` | because |')) })),
      'rule 1'
    )
  )
  ok(
    'rule 1: a posture cell that is prose rather than a member fires',
    fires(
      check(
        world({
          matrix: readMatrix(doc('| `TenantThing` | gone | **fail-open, announced at boot** | because |')),
        })
      ),
      'rule 1'
    )
  )
  ok(
    'rule 1: ENLARGING the array never turns this red, which is CTR-08\'s second mutant',
    check(world({ postures: new Set([...POSTURES, 'fail-eventually']) })).violations.length === 0
  )

  // --- rules 2 and 3 --------------------------------------------------------------------------
  ok(
    'rule 2: a row naming no declared contract fires',
    fires(
      check(world({ matrix: readMatrix(doc('| `TenantGhost` | gone | `fail-open` | because |')) })),
      'rule 2'
    )
  )
  ok(
    'rule 2: a row whose contract cell is not a code span fires',
    fires(
      check(world({ matrix: readMatrix(doc('| TenantThing | gone | `fail-open` | because |')) })),
      'rule 2'
    )
  )
  ok(
    'rule 2: a name the VOCABULARY module declares is not a contract',
    fires(
      check(
        world({
          matrix: readMatrix(doc('| `FailurePolicy` | gone | `fail-open` | because |')),
          contracts: new Map([
            ['thing.ts', 'export interface TenantThing {}'],
            [VOCABULARY, "export type FailurePolicy = 'a'\nexport const FAILURE_POLICIES = ['a'] as const"],
          ]),
        })
      ),
      'rule 2'
    )
  )
  ok(
    'rule 3: THE REVERSE ARM FIRES for a contract with no row, which is CTR-04\'s mutant',
    fires(
      check(
        world({
          contracts: new Map([
            ['thing.ts', 'export interface TenantThing {}'],
            ['fifth.ts', 'export interface TenantFifth {}'],
            [VOCABULARY, "export const FAILURE_POLICIES = ['fail-open'] as const"],
          ]),
        })
      ),
      'rule 3'
    )
  )
  ok(
    'rule 3: two rows for one contract module fires',
    fires(
      check(
        world({
          matrix: readMatrix(
            doc('| `TenantThing` | gone | `fail-open` | a |\n| `TenantOther` | gone | `fail-closed` | b |')
          ),
          contracts: new Map([
            ['thing.ts', 'export interface TenantThing {}\nexport interface TenantOther {}'],
            [VOCABULARY, "export const FAILURE_POLICIES = ['fail-open', 'fail-closed'] as const"],
          ]),
        })
      ),
      'rule 3'
    )
  )
  ok(
    'rules 2 and 3: a contract module declaring SEVERAL interfaces needs only one rowed, like queue.ts',
    check(
      world({
        contracts: new Map([
          ['thing.ts', 'export interface TenantThing {}\nexport interface TenantThingStats {}'],
          [VOCABULARY, "export const FAILURE_POLICIES = ['fail-open'] as const"],
        ]),
      })
    ).violations.length === 0
  )

  // --- rule 4 ---------------------------------------------------------------------------------
  ok(
    'rule 4: an adapter reaching no contract fires',
    fires(
      check(world({ adapters: new Map([['thing_lib.ts', "const x = () => import('lib')"]]) })),
      'rule 4'
    )
  )
  ok(
    'rule 4: an adapter reaching two contracts fires',
    fires(
      check(
        world({
          adapters: new Map([
            [
              'thing_lib.ts',
              "import type { A } from '../contracts/thing.js'\nimport type { B } from '../contracts/other.js'\nconst x = () => import('lib')",
            ],
          ]),
        })
      ),
      'rule 4'
    )
  )
  ok(
    'rule 4: THE REVERSE ARM FIRES for a rowed contract with no adapter',
    fires(check(world({ adapters: new Map() })), 'rule 4')
  )
  ok(
    'rule 4: two adapters for one contract fires',
    fires(
      check(
        world({
          adapters: new Map([
            ['thing_lib.ts', "import type { T } from '../contracts/thing.js'\nconst x = () => import('lib')"],
            ['thing_other.ts', "import type { T } from '../contracts/thing.js'\nconst y = () => import('lib2')"],
          ]),
        })
      ),
      'rule 4'
    )
  )
  ok(
    'rule 4: it reads the IMPORTS and not the filename, so a renamed adapter still resolves',
    check(
      world({
        adapters: new Map([
          ['anything_at_all.ts', "import type { T } from '../contracts/thing.js'\nconst x = () => import('lib')"],
        ]),
      })
    ).violations.length === 0
  )

  // --- rule 5 ---------------------------------------------------------------------------------
  ok(
    'rule 5: AN OPTIONAL PEER NO ADAPTER LOADS FIRES, which is the fifth-peer case',
    fires(check(world({ peers: ['lib', 'newcomer'] })), 'rule 5')
  )
  ok(
    'rule 5: declaring that peer with a reason clears it',
    !fires(
      check(world({ peers: ['lib', 'newcomer'], exceptions: { newcomer: 'because' } })),
      'rule 5'
    )
  )
  ok(
    'rule 5: THE REVERSE ARM FIRES when a declared exception acquires an adapter',
    fires(
      check(
        world({
          peers: ['lib'],
          exceptions: { lib: 'because' },
        })
      ),
      'rule 5'
    )
  )
  ok(
    'rule 5: an exception naming a peer that is no longer optional fires',
    fires(check(world({ exceptions: { gone: 'because' } })), 'rule 5')
  )
  ok(
    'rule 5: two adapters loading one peer fires',
    fires(
      check(
        world({
          contracts: new Map([
            ['thing.ts', 'export interface TenantThing {}'],
            ['other.ts', 'export interface TenantOther {}'],
            [VOCABULARY, "export const FAILURE_POLICIES = ['fail-open', 'fail-closed'] as const"],
          ]),
          matrix: readMatrix(
            doc('| `TenantThing` | gone | `fail-open` | a |\n| `TenantOther` | gone | `fail-closed` | b |')
          ),
          adapters: new Map([
            ['thing_lib.ts', "import type { T } from '../contracts/thing.js'\nconst x = () => import('lib')"],
            ['other_lib.ts', "import type { O } from '../contracts/other.js'\nconst y = () => import('lib')"],
          ]),
        })
      ),
      'rule 5'
    )
  )
  ok(
    'rule 5: a peer whose adapter implements an UNROWED contract fires',
    fires(
      check(
        world({
          matrix: readMatrix(doc('| `TenantOther` | gone | `fail-open` | because |')),
          contracts: new Map([
            ['thing.ts', 'export interface TenantThing {}'],
            ['other.ts', 'export interface TenantOther {}'],
            [VOCABULARY, "export const FAILURE_POLICIES = ['fail-open'] as const"],
          ]),
          adapters: new Map([
            ['other_x.ts', "import type { O } from '../contracts/other.js'\nconst y = () => import('x')"],
            ['thing_lib.ts', "import type { T } from '../contracts/thing.js'\nconst x = () => import('lib')"],
          ]),
        })
      ),
      'rule 5'
    )
  )
  ok(
    'rule 5: a NON-optional peer is not this rule\'s business',
    check(world({ peers: ['lib'] })).violations.length === 0
  )

  // --- the real tree, which is the case that finds things ---------------------------------------
  if (existsSync(join(ROOT, MATRIX_DOC)) && existsSync(join(ROOT, CONTRACTS_DIR))) {
    const realMatrix = readMatrix(readFileSync(join(ROOT, MATRIX_DOC), 'utf8'))
    ok('the real tree: the matrix is readable where this gate expects it', realMatrix !== undefined)
    ok('the real tree: it has four rows', realMatrix?.length === 4)
    ok(
      'the real tree: every posture cell is a bare member in a code span',
      realMatrix?.every((r) => r.postureIsCode) === true
    )
    ok(
      'the real tree: the cache row carries the announced posture',
      realMatrix?.some((r) => r.posture === 'fail-open-announced') === true
    )
    const realContracts = readDir(CONTRACTS_DIR)
    const realPostures = readPostures(realContracts.get(VOCABULARY) ?? '')
    const manifest = JSON.parse(readFileSync(join(ROOT, PACKAGE_JSON), 'utf8'))
    const realPeers = optionalPeers(manifest)
    ok('the real tree: there are four optional peers', realPeers.length === 4)
    ok(
      'the real tree: `@adonisjs/queue` is the declared exception',
      Object.hasOwn(PEERS_WITHOUT_A_POSTURE, '@adonisjs/queue') && realPeers.includes('@adonisjs/queue')
    )
    const real = check({
      matrix: realMatrix ?? [],
      postures: new Set(realPostures ?? []),
      contracts: realContracts,
      adapters: readDir(ADAPTERS_DIR),
      peers: realPeers,
      exceptions: PEERS_WITHOUT_A_POSTURE,
      // The capability half runs over the REAL document and the REAL sources here, because a rule
      // driven only by fixtures is a rule that has been shown to be consistent and never to be
      // about this repository.
      capabilityMatrix: readCapabilityMatrix(readFileSync(join(ROOT, MATRIX_DOC), 'utf8')) ?? [],
      requirements: existsSync(join(ROOT, SOL_SRC))
        ? readRequirements(sourcesUnder(join(ROOT, SOL_SRC), SOL_SRC))
        : [],
    })
    ok(
      `the real tree: clean (${real.violations.join(' | ') || 'no violations'})`,
      real.violations.length === 0
    )
    ok(
      'the real tree: the capability half has a subject',
      existsSync(join(ROOT, SOL_SRC)) &&
        readRequirements(sourcesUnder(join(ROOT, SOL_SRC), SOL_SRC)).length >= REQUIREMENT_FLOOR
    )
  }

  // --- rules 6, 7 and 8: the capability half ---------------------------------------------------
  const capDoc = (rows) =>
    `# x\n\n${CAPABILITY_SECTION}\n\nprose\n\n| ${CAPABILITY_FIRST_COLUMN} | Without it | Posture | Why |\n|---|---|---|---|\n${rows}\n\nmore prose\n\n## 5. Next\n`

  const REQ = "export const METERING_CAPABILITY = {\n  name: 'metering',\n  whenAbsent: 'fail-closed',\n} as const satisfies CapabilityRequirement<'metering'>"

  const capWorld = (over = {}) =>
    world({
      capabilityMatrix: readCapabilityMatrix(capDoc('| `metering` | gone | `fail-closed` | because |')),
      requirements: readRequirements(new Map([['src/metering/metering_capability.ts', REQ]])),
      ...over,
    })

  ok('readCapabilityMatrix: one row comes back', readCapabilityMatrix(capDoc('| `a` | x | `fail-open` | y |'))?.length === 1)
  ok(
    'readCapabilityMatrix: it stops at the next heading of any depth',
    readCapabilityMatrix(`${CAPABILITY_SECTION}\n\n| ${CAPABILITY_FIRST_COLUMN} | a | Posture | b |\n|---|---|---|---|\n| \`a\` | x | \`fail-open\` | y |\n\n### 4b. other\n\n| ${CAPABILITY_FIRST_COLUMN} | a | Posture | b |\n|---|---|---|---|\n| \`b\` | x | \`fail-open\` | y |\n`)?.length === 1
  )
  ok(
    'readCapabilityMatrix: a missing section is undefined and not an empty table',
    readCapabilityMatrix('# x\n\nno section here\n') === undefined
  )
  ok(
    'readCapabilityMatrix: the CONTRACT table is not mistaken for this one',
    readCapabilityMatrix(doc('| `A` | x | `fail-open` | y |')) === undefined
  )

  ok('readRequirements: the satisfies form is read', readRequirements(new Map([['a.ts', REQ]])).length === 1)
  ok(
    'readRequirements: the posture comes back as written',
    readRequirements(new Map([['a.ts', REQ]]))[0].whenAbsent === 'fail-closed'
  )
  ok(
    'readRequirements: a plain annotated declaration is read too',
    readRequirements(
      new Map([['a.ts', "export const C: CapabilityRequirement<'x'> = { name: 'x', whenAbsent: 'fail-open' }"]])
    ).length === 1
  )
  ok(
    'readRequirements: an UNEXPORTED declaration is not a declaration anybody can resolve',
    readRequirements(new Map([['a.ts', "const C = { name: 'x', whenAbsent: 'fail-open' } as const"]])).length === 0
  )
  ok(
    'readRequirements: an object with no whenAbsent is not a requirement',
    readRequirements(new Map([['a.ts', "export const C = { name: 'x' } as const"]])).length === 0
  )
  ok(
    'readRequirements: the name in a comment is not a declaration, which a grep would take',
    readRequirements(new Map([['a.ts', "// export const C = { name: 'x', whenAbsent: 'fail-open' }"]])).length === 0
  )

  ok('the capability world is clean', check(capWorld()).violations.length === 0)
  ok(
    'rule 6 fires when a declared capability has no row, which is BND-03 own mutant',
    fires(
      check(capWorld({
        capabilityMatrix: readCapabilityMatrix(capDoc('| `other` | gone | `fail-open` | because |')),
      })),
      'rule 6'
    )
  )
  ok(
    'rule 6 fires when two modules declare one capability',
    fires(
      check(capWorld({
        requirements: readRequirements(
          new Map([
            ['src/metering/metering_capability.ts', REQ],
            ['src/elsewhere/other.ts', REQ],
          ])
        ),
      })),
      'rule 6'
    )
  )
  ok(
    'rule 7 fires on a row no requirement declares, the posture no code can take',
    fires(
      check(capWorld({
        capabilityMatrix: readCapabilityMatrix(
          capDoc('| `metering` | gone | `fail-closed` | because |\n| `invented` | gone | `fail-open` | because |')
        ),
      })),
      'rule 7'
    )
  )
  ok(
    'rule 7 fires on a capability cell that is not a code span',
    fires(
      check(capWorld({
        capabilityMatrix: readCapabilityMatrix(capDoc('| metering | gone | `fail-closed` | because |')),
      })),
      'rule 7'
    )
  )
  ok(
    'rule 7 fires on two rows for one capability',
    fires(
      check(capWorld({
        capabilityMatrix: readCapabilityMatrix(
          capDoc('| `metering` | gone | `fail-closed` | because |\n| `metering` | gone | `fail-open` | because |')
        ),
      })),
      'rule 7'
    )
  )
  ok(
    'rule 8 fires when the row says a posture the code does not take',
    fires(
      check(capWorld({
        capabilityMatrix: readCapabilityMatrix(capDoc('| `metering` | gone | `fail-open` | because |')),
      })),
      'rule 8'
    )
  )
  ok(
    'rule 8 fires on a posture outside the vocabulary',
    fires(
      check(capWorld({
        capabilityMatrix: readCapabilityMatrix(capDoc('| `metering` | gone | `fail-eventually` | because |')),
      })),
      'rule 8'
    )
  )
  ok(
    'rule 8 fires on a posture cell that is not a code span',
    fires(
      check(capWorld({
        capabilityMatrix: readCapabilityMatrix(capDoc('| `metering` | gone | fail-closed | because |')),
      })),
      'rule 8'
    )
  )
  ok(
    'the capability rules have no subject and no opinion when neither input is given',
    check(world()).violations.length === 0
  )

  console.log(
    `check-policy-matrix --self-test: ${passed + failed} case(s), ${passed} passed, ${failed} failed`
  )
  return failed === 0
}

// Guarded: importing this module must not run a scan. Node 24.2.0 is where `import.meta.main`
// begins to exist; below it the global is `undefined` and the script would exit 0 having examined
// nothing, which is how 33 guards here were silent no-ops.
if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)
  else main()
}
