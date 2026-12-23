/**
 * Checks that every contract a satellite DECLARES but another package's design OWNS is written
 * down, and that the declaration cannot outlive the reason for it.
 *
 * WHY IT EXISTS, and the reason is one decision rather than a class of defect. `03-abi.md` section
 * 3 gives sol's `/metering` entry "the quota contract: the reservation type, its parser, the rail
 * interface, the failure vocabulary and the exception. No engine", and `02-boundary.md` refuses in
 * writing the arrangement where the engine's package owns the type instead: it "makes `ai`,
 * `billing` and `conto` peer-depend on `@lasagna/quotas` in order to name `QuotaReservation`. A
 * package three satellites must install to interoperate is a second kernel, and it would be one
 * nobody designed." The contract is wave 7's and has not landed, and on 2026-11-11 the user
 * decided to land the three satellites anyway. So `@adonisjs-lasagna/quotas` declares
 * `QuotaReservation` against the design, and this guard is what stops that being invisible.
 *
 * THE RETIREMENT IS THE POINT. A row is admitted only while the OWNING entry's golden does not
 * declare the name. The day sol's wave 7 publishes `QuotaReservation` from `/metering`, rule 3
 * goes red and somebody has to delete the local declaration and re-point its readers. A row whose
 * declaration has already gone is red too, under rule 2, so the list can only shrink. That is the
 * shape `anchor-debt.json` and `invariant-debt.json` have, and the reason is the same: a list that
 * can only shrink is a list somebody has to look at.
 *
 * RULE 4 IS THE OTHER DIRECTION and it is the one that catches what nobody decided. A satellite
 * that declares a name the kernel ALREADY publishes, with no row here, is red: two declarations of
 * one name across a package boundary is the state this file exists to make visible, whether it
 * arrived by decision or by accident.
 *
 * WHAT IT CANNOT TELL, in the words `00-foundation.md` asks for, and it is the weaker half. It
 * compares NAMES against a golden, so it holds the ARRIVAL of the real contract and never the
 * FIDELITY of the stand-in. `QuotaReservation` as declared in the quotas satellite is a flat
 * record where `14-metering.md`'s MTR-01 specifies a discriminated union with the inert case as a
 * member, and no rule here can see that difference. The divergence is written in the type's own
 * docblock, which is prose, and prose is not a control.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const LEDGER = 'contract-debt.json'

/** Every field a row must carry. A row missing one of them is not a declaration anybody can read. */
const REQUIRED = ['owner', 'entry', 'golden', 'declaredIn', 'wave', 'why']

/**
 * The shortest `why` this gate accepts. A one-liner is how a declared divergence becomes a
 * rubber stamp: the whole value of the row is that somebody had to write down what they were
 * doing and against which document.
 */
const WHY_FLOOR = 120

/** Does a source text declare this exported name? */
export function declaresName(source, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(
    `export\\s+(?:declare\\s+)?(?:abstract\\s+)?(?:interface|type|class|const|function|enum)\\s+${escaped}\\b`
  ).test(source)
}

/** Every `.ts` under a directory, relative to it. */
function sourceFiles(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.') || entry === 'node_modules' || entry === 'build') continue
    const abs = join(dir, entry)
    if (statSync(abs).isDirectory()) sourceFiles(abs, base, out)
    else if (entry.endsWith('.ts')) out.push(relative(base, abs).split('\\').join('/'))
  }
  return out
}

/**
 * Read the tree into the plain shape `judge` takes: every satellite package with its ledger, its
 * sources, and every golden any package commits.
 */
export function readTree(root = ROOT) {
  const packagesDir = join(root, 'packages')
  const packages = []
  const goldens = new Map()

  if (!existsSync(packagesDir)) return { packages, goldens }

  for (const name of readdirSync(packagesDir)) {
    const dir = join(packagesDir, name)
    const pkgPath = join(dir, 'package.json')
    if (!existsSync(pkgPath)) continue

    let pkg
    try {
      pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    } catch {
      pkg = undefined
    }

    // Every golden in the tree, keyed by its repo-relative path, so a row can name one in any
    // package and rule 4 can read all of them.
    const etc = join(dir, 'etc')
    if (existsSync(etc)) {
      for (const file of readdirSync(etc)) {
        if (!file.endsWith('.api.md')) continue
        const rel = `packages/${name}/etc/${file}`
        goldens.set(rel, { owner: pkg?.name, text: readFileSync(join(etc, file), 'utf8') })
      }
    }

    const ledgerPath = join(dir, LEDGER)
    let ledger
    let ledgerError
    if (existsSync(ledgerPath)) {
      try {
        ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
      } catch (error) {
        ledgerError = error.message
      }
    }

    const srcDir = join(dir, 'src')
    const sources = new Map()
    for (const rel of sourceFiles(srcDir)) {
      sources.set(`src/${rel}`, readFileSync(join(srcDir, rel), 'utf8'))
    }

    packages.push({
      dir: `packages/${name}`,
      name: pkg?.name ?? `packages/${name}`,
      isSatellite: pkg?.lasagnaSatellite !== undefined,
      ledger,
      ledgerError,
      sources,
    })
  }

  return { packages, goldens }
}

/** Every exported declaration name in a package's sources, with the file that declares it. */
function exportedNames(sources) {
  const found = new Map()
  const re =
    /export\s+(?:declare\s+)?(?:abstract\s+)?(?:interface|type|class|const|function|enum)\s+([A-Za-z_$][\w$]*)/g
  for (const [file, text] of sources) {
    for (const m of text.matchAll(re)) {
      if (!found.has(m[1])) found.set(m[1], file)
    }
  }
  return found
}

export function judge({ packages, goldens }) {
  const violations = []
  let rows = 0
  let ledgers = 0
  let satellites = 0
  let namesScanned = 0

  for (const pkg of packages) {
    if (!pkg.isSatellite) continue
    satellites += 1

    if (pkg.ledgerError !== undefined) {
      violations.push(`${pkg.dir}/${LEDGER}: does not parse (${pkg.ledgerError})`)
      continue
    }

    const borrowed = pkg.ledger?.borrowed
    if (pkg.ledger !== undefined && (borrowed === null || typeof borrowed !== 'object')) {
      violations.push(`${pkg.dir}/${LEDGER}: has no "borrowed" object, so it declares nothing`)
      continue
    }
    if (borrowed !== undefined) ledgers += 1

    const declared = new Set()

    for (const [name, row] of Object.entries(borrowed ?? {})) {
      rows += 1
      declared.add(name)

      if (row === null || typeof row !== 'object') {
        violations.push(`${pkg.name}: the row for ${name} is not an object`)
        continue
      }

      const missing = REQUIRED.filter((field) => row[field] === undefined)
      if (missing.length > 0) {
        violations.push(
          `${pkg.name}: the row for ${name} declares no ${missing.join(', ')}. A borrowed contract ` +
            `is a decision, and a decision nobody can read is not one`
        )
        continue
      }
      if (!Number.isInteger(row.wave)) {
        violations.push(`${pkg.name}: the row for ${name} has a wave that is not a whole number`)
      }
      if (typeof row.why !== 'string' || row.why.length < WHY_FLOOR) {
        violations.push(
          `${pkg.name}: the row for ${name} has a why of ${String(row.why).length} characters and ` +
            `the floor is ${WHY_FLOOR}. This row is the only place the decision to declare another ` +
            `package's contract is argued`
        )
      }

      // Rule 2: the declaration the row excuses has to be here. A row whose declaration is gone
      // is a row excusing nothing, and it would sit in the file for ever.
      const source = pkg.sources.get(row.declaredIn)
      if (source === undefined) {
        violations.push(
          `${pkg.name}: the row for ${name} names ${row.declaredIn}, which is not a source file of ` +
            `this package`
        )
      } else if (!declaresName(source, name)) {
        violations.push(
          `${pkg.name}: the row for ${name} names ${row.declaredIn} and that file no longer ` +
            `declares it. The declaration went and the row stayed, so delete the row`
        )
      }

      // Rule 3: the retirement trigger. While the owner does not publish the name, the row is
      // admitted; the day it does, there are two declarations of one contract and this is red.
      const golden = goldens.get(row.golden)
      if (golden === undefined) {
        violations.push(
          `${pkg.name}: the row for ${name} names golden ${row.golden}, which is not a golden in ` +
            `this repository, so nothing can tell whether the real contract has arrived`
        )
      } else if (declaresName(golden.text, name)) {
        violations.push(
          `${pkg.name}: ${row.owner}'s ${row.entry} NOW DECLARES ${name}, so the real contract has ` +
            `landed and this declaration is a second one. Delete ${name} from ${row.declaredIn}, ` +
            `re-point its readers at ${row.owner}${row.entry.replace(/^\./, '')}, and remove this row`
        )
      }
    }

    // Rule 4: the other direction. A name this package declares that a golden elsewhere already
    // publishes, with no row, is an undeclared second declaration of somebody else's contract.
    const names = exportedNames(pkg.sources)
    namesScanned += names.size
    for (const [name, file] of names) {
      if (declared.has(name)) continue
      for (const [goldenPath, golden] of goldens) {
        if (goldenPath.startsWith(`${pkg.dir}/`)) continue
        if (!declaresName(golden.text, name)) continue
        violations.push(
          `${pkg.name}: ${file} declares ${name}, which ${golden.owner ?? goldenPath} already ` +
            `publishes (${goldenPath}), and ${LEDGER} has no row for it. Import it, or declare why ` +
            `this package owns a second one`
        )
        break
      }
    }
  }

  return { violations, rows, ledgers, satellites, namesScanned, goldens: goldens.size }
}

async function main() {
  const tree = readTree()
  const result = judge(tree)

  console.log(
    `packages: ${result.satellites} satellite(s), ${result.rows} borrowed contract row(s) in ` +
      `${result.ledgers} ledger(s) read, ` +
      `${result.namesScanned} exported name(s) scanned against ${result.goldens} golden(s)`
  )
  for (const v of result.violations) console.log(`VIOLACION  ${v}`)

  if (result.violations.length > 0) {
    console.log(`check-satellite-contract-debt: ${result.violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-satellite-contract-debt: every borrowed contract is declared, still declared, and still ' +
      'absent from the golden that will retire it'
  )
}

async function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok, detail = '') => {
    cases += 1
    if (!ok) {
      failures += 1
      console.log(`FAIL  ${name}  ${detail}`)
    } else console.log(`ok    ${name}`)
  }

  const WHY = 'x'.repeat(WHY_FLOOR + 10)

  const row = (over = {}) => ({
    owner: '@k/kernel',
    entry: './metering',
    golden: 'packages/kernel/etc/kernel.metering.api.md',
    declaredIn: 'src/types.ts',
    wave: 7,
    why: WHY,
    ...over,
  })

  const tree = (over = {}) => ({
    packages: [
      {
        dir: 'packages/sat',
        name: '@k/sat',
        isSatellite: true,
        ledger: 'ledger' in over ? over.ledger : { borrowed: { Borrowed: row() } },
        ledgerError: over.ledgerError,
        sources: over.sources ?? new Map([['src/types.ts', 'export interface Borrowed { id: string }']]),
      },
    ],
    goldens:
      over.goldens ??
      new Map([
        [
          'packages/kernel/etc/kernel.metering.api.md',
          { owner: '@k/kernel', text: 'export class SomethingElse {}' },
        ],
      ]),
  })

  // ---- the admitted state -----------------------------------------------------------------------
  say('null mutant: a row whose declaration is here and whose golden is silent passes', judge(tree()).violations.length === 0, JSON.stringify(judge(tree()).violations))
  say('the row count is reported', judge(tree()).rows === 1)
  say('a satellite with no ledger at all passes, because it borrows nothing', judge(tree({ ledger: undefined })).violations.length === 0)
  say(
    'a non-satellite package is not judged',
    judge({
      packages: [{ dir: 'packages/k', name: '@k/kernel', isSatellite: false, sources: new Map(), ledger: undefined }],
      goldens: new Map(),
    }).violations.length === 0
  )

  // ---- rule 3, the retirement -------------------------------------------------------------------
  say(
    'the day the owner publishes the name, the row is red',
    judge(
      tree({
        goldens: new Map([
          [
            'packages/kernel/etc/kernel.metering.api.md',
            { owner: '@k/kernel', text: 'export interface Borrowed { id: string }' },
          ],
        ]),
      })
    ).violations.some((v) => v.includes('NOW DECLARES Borrowed'))
  )
  say(
    'and the message names what to do',
    judge(
      tree({
        goldens: new Map([
          [
            'packages/kernel/etc/kernel.metering.api.md',
            { owner: '@k/kernel', text: 'export interface Borrowed {}' },
          ],
        ]),
      })
    ).violations.some((v) => v.includes('re-point its readers'))
  )
  say(
    'a row naming a golden this repository does not have is red',
    judge(tree({ goldens: new Map() })).violations.some((v) => v.includes('not a golden in this repository'))
  )

  // ---- rule 2, the row cannot outlive its declaration -------------------------------------------
  say(
    'a row whose file no longer declares the name is red',
    judge(tree({ sources: new Map([['src/types.ts', 'export interface Other {}']]) })).violations.some((v) =>
      v.includes('no longer')
    )
  )
  say(
    'a row naming a file that is not in the package is red',
    judge(tree({ sources: new Map([['src/elsewhere.ts', 'export interface Borrowed {}']]) })).violations.some((v) =>
      v.includes('not a source file')
    )
  )

  // ---- rule 1, the row is readable --------------------------------------------------------------
  for (const field of REQUIRED) {
    const partial = row()
    delete partial[field]
    say(
      `a row with no ${field} is red`,
      judge(tree({ ledger: { borrowed: { Borrowed: partial } } })).violations.some((v) =>
        v.includes(`declares no ${field}`)
      )
    )
  }
  say(
    'a short why is red, because the row is where the decision is argued',
    judge(tree({ ledger: { borrowed: { Borrowed: row({ why: 'because' }) } } })).violations.some((v) =>
      v.includes('the floor is')
    )
  )
  say(
    'a wave that is not a whole number is red',
    judge(tree({ ledger: { borrowed: { Borrowed: row({ wave: 7.5 }) } } })).violations.some((v) =>
      v.includes('not a whole number')
    )
  )
  say(
    'a ledger with no borrowed object is red',
    judge(tree({ ledger: { rows: {} } })).violations.some((v) => v.includes('no "borrowed" object'))
  )
  say('a ledger that does not parse is red', judge(tree({ ledgerError: 'bad json' })).violations.some((v) => v.includes('does not parse')))

  // ---- rule 4, the undeclared direction ---------------------------------------------------------
  say(
    'a name the kernel already publishes, with no row, is red',
    judge(
      tree({
        ledger: { borrowed: {} },
        sources: new Map([['src/types.ts', 'export interface Shared {}']]),
        goldens: new Map([
          ['packages/kernel/etc/kernel.api.md', { owner: '@k/kernel', text: 'export interface Shared {}' }],
        ]),
      })
    ).violations.some((v) => v.includes('has no row for it'))
  )
  say(
    'the same name WITH a row is admitted, which is the whole point of the ledger',
    judge(
      tree({
        ledger: { borrowed: { Shared: row({ golden: 'packages/kernel/etc/kernel.api.md' }) } },
        sources: new Map([['src/types.ts', 'export interface Shared {}']]),
        goldens: new Map([
          ['packages/kernel/etc/kernel.api.md', { owner: '@k/kernel', text: 'export class Other {}' }],
        ]),
      })
    ).violations.length === 0
  )
  say(
    "a package's OWN golden publishing its own name is not a collision",
    judge(
      tree({
        ledger: { borrowed: {} },
        sources: new Map([['src/types.ts', 'export interface Mine {}']]),
        goldens: new Map([
          ['packages/sat/etc/sat.api.md', { owner: '@k/sat', text: 'export interface Mine {}' }],
        ]),
      })
    ).violations.length === 0
  )

  // ---- the name reader --------------------------------------------------------------------------
  say('declaresName reads an interface', declaresName('export interface A {}', 'A'))
  say('declaresName reads a type alias', declaresName('export type A = string', 'A'))
  say('declaresName reads a class', declaresName('export class A {}', 'A'))
  say('declaresName reads a const', declaresName('export const A = 1', 'A'))
  say('declaresName reads a function', declaresName('export function A() {}', 'A'))
  say('declaresName reads an api-extractor declare', declaresName('export declare const A: number', 'A'))
  say('declaresName does not match a prefix', !declaresName('export interface AB {}', 'A'))
  say('declaresName does not match a mere mention', !declaresName('// A is nice\nimport { A } from "x"', 'A'))
  say('declaresName does not match a re-export', !declaresName('export { A } from "./a.js"', 'A'))

  // ---- the real tree, judged last and for real --------------------------------------------------
  const real = judge(readTree())
  say('real: the repository is judged clean', real.violations.length === 0, JSON.stringify(real.violations))
  // NO ROW IS WHAT THIS LIST IS FOR, so the case asks whether a ledger was READ and not whether it is
  // in debt. It used to demand one row, and wave 7 then landed the real `QuotaReservation`, the row
  // and the local declaration left together exactly as the header above predicts, and this suite went
  // red over the gate having worked. Zero rows and no ledger are two answers that print the same
  // number, so what is held is the one that is a defect.
  say('real: at least one ledger was read, so no rows is an answer and not a silence', real.ledgers >= 1, `${real.ledgers}`)
  say('real: rule 4 scanned a non-trivial number of names', real.namesScanned > 30, `${real.namesScanned}`)
  say('real: it read the goldens it judges against', real.goldens >= 19, `${real.goldens}`)

  console.log(`check-satellite-contract-debt --self-test: ${cases} case(s), ${failures} failure(s)`)
  if (failures > 0) process.exitCode = 1
}

if (import.meta.main === undefined) {
  console.error(
    `check-satellite-contract-debt: Node ${process.versions.node} does not have import.meta.main, ` +
      `so this guard would exit 0 having examined nothing. Use >=24.2.0.`
  )
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) await selfTest()
  else await main()
}
