#!/usr/bin/env node
/**
 * WRM-06's and WRM-01's scan: no package outside sol declares a registry of audit destinations, and
 * none declares a chain implementation.
 *
 * ONE FILE AND TWO CLAUSES, WHICH IS WHAT THE FIX ORDER ASKS FOR. `13-audit-worm.md` says WRM-06's
 * wave creates this scan and WRM-01's wave adds the checksum clause to it, and its 2026-12-01
 * re-point records that both land in the same wave, so "the ordering between them is internal: the
 * registry clause is written first and the checksum clause joins the same scan". That is why this is
 * not two files. The name is this commit's: NO document of the bundle writes a filename for it,
 * WRM-01's mechanism saying "a source scan" and WRM-06's saying "a second clause on the scan WRM-01's
 * wave introduces", which is why `guards.register.mjs` deliberately carried no AWAITED row for it
 * and said so, on ABI-03's precedent.
 *
 * WHAT IT HOLDS, over `packages/` with sol excluded.
 *
 *   1. No collection type whose members carry a `write` taking an audit entry, which is WRM-06's
 *      "a registry of audit destinations" in the terms a scanner can read.
 *   2. No function computing a checksum over a previous-checksum field, which is WRM-01's fork.
 *
 * CLAUSE 2 HAS A DECLARED ROW ON ITS FIRST RUN AND THAT IS THE DESIGN RATHER THAN A RETREAT. The AI
 * satellite's `ai_audit_writer.ts` declares `auditChecksum(row, seq, prevChecksum)`, and
 * `13-audit-worm.md`'s re-point of 2026-12-01 routes WRM-01's DELETION to wave 10 by the user's
 * decision, on the measurement that reversed the altitude argument: `design/ai-rebuild/09-audit-chain.md`
 * closed eight invariants over that fork, persisted anchors, a paged chain read, a monotonic
 * checkpoint, a keyed principal MAC seam, a bind mint, a replication standing reader and a query
 * parser, with five guards of its own, and sol's primitive carries none of them. Deleting it in wave
 * 8 would delete the better implementation in favour of the one this document is still repairing. So
 * what lands is the scan with that fork as a DECLARED row carrying its owner and its wave, which is
 * the shape `raw-transaction.debt.json` and `mutant-coverage.debt.json` already have: a NEW fork is
 * red, the existing one is named, and nothing is quiet. The ledger is held in BOTH directions, so a
 * row whose file no longer forks is red too and the list only shrinks.
 *
 * CLAUSE 1 HAS NO SUBJECT TODAY AND THE INVARIANT SAYS SO IN ADVANCE. WRM-06's own field records that
 * its anti-fork clause "has no subject in this tree at all until a satellite package exists beside
 * sol", and four do now, so the clause is checkable rather than hypothetical: measured on 2026-12-02
 * it finds nothing, because the AI satellite's sinks are a different surface, six per-domain
 * `append(event)` writers into its own chain rather than a registry of off-box destinations. That
 * distinction is the fix order's and it is the reason clause 1 looks for a COLLECTION of writers and
 * not for a writer.
 *
 * WHAT IT CANNOT DO, which both invariants state. Both clauses are name-shaped, so a determined fork
 * under other names passes: clause 2 looks for a checksum function reading a previous-checksum
 * parameter or field, and a chain that called them `digest` and `ancestor` is invisible. Neither
 * clause is what stops a fork. Removing the reason to fork is, and these only make the cheap version
 * of it visible, which is WRM-06's own sentence about itself.
 *
 *   node scripts/check-no-audit-forks.mjs
 *   node scripts/check-no-audit-forks.mjs --self-test
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 24 || (major === 24 && minor < 2)) {
  console.error(
    `check-no-audit-forks: Node ${process.versions.node} is below the 24.2.0 floor this repository ` +
      `declares. 33 guards test \`import.meta.main\`, which begins to exist in 24.2.0, so below it a ` +
      `guard exits 0 having examined nothing. Refusing rather than passing.`
  )
  process.exit(2)
}

const ROOT = process.cwd()
const PACKAGES = 'packages'
/** Sol owns both surfaces, so it is the one package these clauses are not about. */
export const HOME_PACKAGE = 'sol'
export const LEDGER = 'packages/sol/audit-forks.debt.json'

/** Comments out, strings kept: the subject is declarations, and this file's prose names the shapes. */
export function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

/**
 * Clause 1: a member shape carrying a `write` that takes an audit entry, inside a collection.
 *
 * The two halves are deliberate. A `write(entry: AuditLogEntry)` member alone is a destination, which
 * a satellite is entitled to IMPLEMENT against sol's published contract; what WRM-06 forbids is a
 * second REGISTRY of them, so the file must also hold a collection of that shape, which in TypeScript
 * is a `Map`, a `Set`, an array or a `Record` naming the same type.
 */
const DESTINATION_MEMBER =
  /\bwrite\s*\(\s*\w+\s*:\s*(\w*Audit\w*Entry|\w*AuditEntry|AuditLogEntry)\b/

/**
 * A collection of that member type, in either of TypeScript's two spellings.
 *
 * THE SECOND SPELLING WAS MISSING ON THE FIRST RUN AND THE COMPILER FOUND WHAT THE GATE DID NOT.
 * Written with the generic forms alone, this clause reported NOTHING over 664 files and read as
 * "no satellite forks the destination contract", while `packages/ai/src/audit/ai_audit_writer.ts`
 * declared the kernel's v1 destination shape again and exposed it as
 * `list(): readonly AuditAnchorDestination[]`. The array-literal form is the commoner of the two in
 * this corpus, so the clause was blind to the shape it was most likely to meet. What surfaced the
 * fork was `npm run build:all` failing in the AI package when WRM-06 changed the kernel's return
 * type, which is the altitude argument arriving as a build error, and this regex is the repair.
 */
const COLLECTION_OF = (name) =>
  new RegExp(
    `\\b(?:Map|Set|Array|Record|ReadonlyMap|ReadonlySet|Iterable|ReadonlyArray)\\s*<[^>]*\\b${name}\\b` +
      `|\\b${name}\\s*\\[\\s*\\]`
  )

/** The declared member type names a file uses, so clause 1 can look for a collection of them. */
const DECLARED_SINK_TYPES = /\b(?:interface|type)\s+(\w*(?:Destination|Sink)\w*)\b/g

/** Clause 2: a checksum function whose inputs include a previous checksum. */
const CHECKSUM_FUNCTION = /\bfunction\s+(\w*[Cc]hecksum\w*)\s*\(([^)]*)\)/g
const PREVIOUS_CHECKSUM = /\bprev(?:ious)?_?[Cc]hecksum\b/

/**
 * Judge one file. `excused` maps a path to the set of CLAUSE NUMBERS its ledger row admits.
 *
 * THE EXEMPTION IS PER (FILE, CLAUSE) AND THE FIRST VERSION WAS PER FILE, which was a hole this
 * gate's own subject walked through on the day it landed. The ledger's one row admits
 * `ai_audit_writer.ts` for CLAUSE 2, the chain, by the user's decision routing WRM-01's deletion to
 * wave 10. File-keyed, that row also excused CLAUSE 1 in the same file, and clause 1's violation was
 * sitting in it: the same module declared the kernel's v1 destination contract again. So the first
 * version of this gate would have reported nothing about the one fork WRM-06 is actually about, in
 * the one file it had a row for, and a self-test case asserted that behaviour as if it were intended.
 * The row carries a `clause` field, so the fix is to read it. It is the same correction ISO-10's
 * ledger took on 2026-12-01 when it went from file-keyed to (file, pattern)-keyed, for the same
 * reason in the same words: a file-keyed ratchet cannot see an entry declaring one thing while
 * another fires.
 */
export function violationsIn(path, source, excused = new Map()) {
  const code = stripComments(source)
  const out = []
  const admitted = excused.get(path) ?? new Set()

  if (DESTINATION_MEMBER.test(code)) {
    const names = [...code.matchAll(DECLARED_SINK_TYPES)].map((m) => m[1])
    const collected = names.some((name) => COLLECTION_OF(name).test(code))
    if (collected && !admitted.has(1)) {
      out.push(
        `${path}: clause 1, a collection of audit destinations outside sol. WRM-06 publishes one ` +
          `registry whose \`write\` returns a receipt, so there is nothing left to fork over: a ` +
          `second registry means a host registers its sinks twice and one of the two reports nothing`
      )
    }
  }

  CHECKSUM_FUNCTION.lastIndex = 0
  let m
  while ((m = CHECKSUM_FUNCTION.exec(code)) !== null) {
    if (!PREVIOUS_CHECKSUM.test(m[2])) continue
    if (admitted.has(2)) continue
    out.push(
      `${path}: clause 2, \`${m[1]}\` computes a checksum over a previous checksum, which is a ` +
        `chain implementation outside sol. WRM-01 publishes one, with a byte golden over its ` +
        `canonicaliser; a second means two definitions of what a chained row IS`
    )
  }

  return out
}

/**
 * Rows whose file no longer forks, which is the ledger's other direction.
 *
 * It takes the KEYS of the clause map, so a row whose file has stopped forking entirely is reported.
 * What it deliberately does not do is check that the file still violates the clause the row NAMES:
 * that would need the clause's own verdict per row, and a row admitted for clause 2 whose file now
 * only violates clause 1 is already reported, because clause 1 is no longer excused by it.
 */
export function staleRows(excused, forking) {
  return [...excused.keys()].filter((path) => !forking.has(path))
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'build' || name === 'coverage') continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, acc)
    else if (name.endsWith('.ts')) acc.push(full)
  }
  return acc
}

const REGISTRY_FIXTURE = `
export interface MySink {
  readonly name: string
  write(entry: AuditLogEntry): Promise<void>
}
export class MyRegistry {
  private readonly sinks = new Map<string, MySink>()
}
`

const CASES = [
  ['a file naming nothing passes', 'export const x = 1', 0],
  [
    'a second registry of audit destinations fails clause 1',
    REGISTRY_FIXTURE,
    1,
  ],
  [
    'a destination IMPLEMENTING sol contract is not a registry and passes',
    `
export const mySink = {
  name: 'datadog',
  write(entry: AuditLogEntry): Promise<AuditSinkReceipt> { return send(entry) },
}
`,
    0,
  ],
  [
    'a declared member type with no collection of it passes, which is the same distinction',
    `
export interface MySink {
  write(entry: AuditLogEntry): Promise<void>
}
`,
    0,
  ],
  [
    'a collection of a differently named sink type still fails',
    `
export type RemoteDestination = { write(e: AuditLogEntry): Promise<void> }
const all: Record<string, RemoteDestination> = {}
`,
    1,
  ],
  [
    'the ARRAY-LITERAL spelling fails, which is the one the first version missed',
    `
export interface AuditAnchorDestination {
  readonly name: string
  write(entry: AuditLogEntry): Promise<void> | void
}
export interface AuditAnchorRegistry {
  list(): readonly AuditAnchorDestination[]
}
`,
    1,
  ],
  [
    'a readonly array of the member type fails too, without the `readonly` keyword',
    `
export type MySink = { write(e: AuditLogEntry): Promise<void> }
declare function all(): MySink[]
`,
    1,
  ],
  [
    'an ALIAS to the kernel contract declares no member and passes, which is the repair',
    `
export type AuditAnchorDestination = AuditLogDestination
export interface AuditAnchorRegistry {
  list(): readonly AuditLogDestination[]
}
`,
    0,
  ],
  [
    'a checksum over a previous checksum fails clause 2',
    'export function auditChecksum(row: Row, seq: number, prevChecksum: string | null): string {}',
    1,
  ],
  [
    'the snake_case spelling fails too',
    'export function chainChecksum(row: Row, prev_checksum: string | null): string {}',
    1,
  ],
  [
    'the long spelling fails too',
    'export function digestRow(previousChecksum: string): string {}\nexport function rowChecksum(previous_checksum: string): string {}',
    1,
  ],
  [
    'a checksum function with no previous checksum passes, since that is not a chain',
    'export function fileChecksum(bytes: Buffer): string {}',
    0,
  ],
  [
    'a comment describing the fork is stripped, so this gate can document itself',
    '// function auditChecksum(row, seq, prevChecksum) was the fork',
    0,
  ],
  [
    'both clauses in one file report twice',
    `${REGISTRY_FIXTURE}\nexport function auditChecksum(row: Row, prevChecksum: string): string {}`,
    2,
  ],
  [
    'a row declaring clause 2 forgives clause 2 in its own file',
    'export function auditChecksum(row: Row, seq: number, prevChecksum: string | null): string {}',
    0,
    'packages/ai/src/audit/ai_audit_writer.ts',
    new Map([['packages/ai/src/audit/ai_audit_writer.ts', new Set([2])]]),
  ],
  [
    'a row declaring clause 2 forgives THAT file and not another',
    'export function auditChecksum(row: Row, seq: number, prevChecksum: string | null): string {}',
    1,
    'packages/quotas/src/chain.ts',
    new Map([['packages/ai/src/audit/ai_audit_writer.ts', new Set([2])]]),
  ],
  [
    'a row declaring clause 2 does NOT forgive clause 1 in the same file, which is the hole this gate walked through on its first run',
    REGISTRY_FIXTURE,
    1,
    'packages/ai/src/audit/ai_audit_writer.ts',
    new Map([['packages/ai/src/audit/ai_audit_writer.ts', new Set([2])]]),
  ],
  [
    'a row declaring clause 1 forgives clause 1 and not clause 2',
    `${REGISTRY_FIXTURE}
export function auditChecksum(row: Row, prevChecksum: string): string {}`,
    1,
    'packages/ai/src/audit/ai_audit_writer.ts',
    new Map([['packages/ai/src/audit/ai_audit_writer.ts', new Set([1])]]),
  ],
  [
    'a row declaring both clauses forgives both',
    `${REGISTRY_FIXTURE}
export function auditChecksum(row: Row, prevChecksum: string): string {}`,
    0,
    'packages/ai/src/audit/ai_audit_writer.ts',
    new Map([['packages/ai/src/audit/ai_audit_writer.ts', new Set([1, 2])]]),
  ],
]

function selfTest() {
  let failures = 0
  for (const [name, source, expected, path = 'packages/metrics/src/x.ts', excused = new Map()] of CASES) {
    const got = violationsIn(path, source, excused).length
    const ok = got === expected
    if (!ok) failures++
    console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}  (violaciones: ${got}, esperadas: ${expected})`)
  }

  // The ledger's other direction, which is what keeps a list that only grows from being a list
  // nobody prunes: a row whose file has stopped forking is a violation of its own.
  const stale = staleRows(
    new Map([['packages/gone/src/x.ts', new Set([2])]]),
    new Set(['packages/ai/src/y.ts'])
  )
  const okStale = stale.length === 1
  if (!okStale) failures++
  console.log(`${okStale ? 'ok   ' : 'FAIL '} a row whose file no longer forks is reported stale`)

  const okKept =
    staleRows(
      new Map([['packages/ai/src/y.ts', new Set([2])]]),
      new Set(['packages/ai/src/y.ts'])
    ).length === 0
  if (!okKept) failures++
  console.log(`${okKept ? 'ok   ' : 'FAIL '} a row whose file still forks is not reported stale`)

  console.log(`\ncheck-no-audit-forks --self-test: ${CASES.length + 2} caso(s), ${failures} fallo(s)`)
  process.exit(failures === 0 ? 0 : 1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()

  const ledgerPath = join(ROOT, LEDGER)
  if (!existsSync(ledgerPath)) {
    console.error(
      `check-no-audit-forks: ${LEDGER} is absent. The ledger is where an admitted fork is declared ` +
        `with its owner and its wave, and a missing ledger is not an empty one: refusing with exit 2 ` +
        `rather than reporting every fork as undeclared or none as admitted.`
    )
    process.exit(2)
  }
  const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
  // THE MAP IS (file -> clauses) AND A ROW WITH NO `clause` ADMITS NOTHING, which is fail-closed on
  // the one field that decides what a row excuses: a row that forgot it would otherwise admit every
  // clause, which is the file-keyed hole this gate shipped with for one afternoon.
  const excused = new Map(
    Object.entries(ledger.forks ?? {}).map(([path, row]) => [
      path,
      new Set(typeof row?.clause === 'number' ? [row.clause] : (row?.clauses ?? [])),
    ])
  )

  const base = join(ROOT, PACKAGES)
  const files = walk(base).filter(
    (file) => relative(base, file).split(sep)[0] !== HOME_PACKAGE
  )

  const violations = []
  const forking = new Set()
  for (const file of files) {
    const path = relative(ROOT, file).split(sep).join('/')
    const source = readFileSync(file, 'utf8')
    if (violationsIn(path, source, new Map()).length > 0) forking.add(path)
    violations.push(...violationsIn(path, source, excused))
  }

  for (const path of staleRows(excused, forking)) {
    violations.push(
      `${LEDGER}: the row for ${path} no longer names a fork, so it is an excuse standing over ` +
        `nothing. Ledgers here are held in both directions and only shrink: delete the row`
    )
  }

  for (const v of violations) console.log(`VIOLACION  ${v}`)
  console.log(
    `check-no-audit-forks: ${files.length} fichero(s) fuera de packages/${HOME_PACKAGE}, ` +
      `${forking.size} con una bifurcacion, ${excused.size} declarada(s), ` +
      `${violations.length} violacion(es). La clausula 1 no encuentra sujeto hoy y es comprobable: ` +
      `los sinks del satelite AI son seis escritores por dominio, no un registro de destinos.`
  )
  process.exit(violations.length === 0 ? 0 : 1)
}
