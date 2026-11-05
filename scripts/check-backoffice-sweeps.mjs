/**
 * ISO-03's ratchet: every cross-tenant sweep is a call somebody can count, and a new one needs a row.
 *
 * `06-isolation.md`'s ISO-03 replaces a comment. The frozen monorepo marked a deliberate cross-tenant
 * read with `// backoffice-scope-exempt: <reason>`, which `00-foundation.md`'s discipline rule 10
 * calls not a control at all: it is invisible to the compiler, nothing can count it, and a reviewer is
 * the only thing between it and a read of every tenant's rows. The invariant's answer has two halves.
 * The compiler holds one: `acrossTenants(Model, trx, reason)` takes ISO-13's `PlatformReadTransaction`
 * and nothing else, so a sweep cannot be written without a platform session to mint one. This gate
 * holds the other: the COUNT cannot rise without a row in a declared ledger.
 *
 * WHY A COUNT AT ALL, when the compiler already requires a session. Because the session is a
 * capability and not a decision. A principal holding `shared-plane:read` can sweep any relation whose
 * model opened itself to that grant, which is the whole purpose of the session; what the ledger
 * records is that a human looked at THIS sweep and said it should exist. The two are different
 * questions and the second is the one a reviewer six months later needs answered.
 *
 * THE ROW CARRIES A PULL-REQUEST REFERENCE BESIDE ITS REASON, which is section 7's decision 3 as the
 * user answered it on 2026-11-03. The asymmetry is the argument: a reason is written once, by the
 * author, at the moment they are most convinced; a reference is checkable later, by somebody else.
 * What this gate CANNOT do is verify that the reference names a real pull request, which it says out
 * loud here rather than implying otherwise: it checks the shape and the presence, and a plausible
 * reference somebody typed clears it. That is the same footing `check-isthmus-pillar.mjs` stands on
 * about copied rows and `check-inputs-adjudicated.mjs` about adjudications, and all three say so.
 *
 * THE FIVE RULES.
 *   1. EVERY CALL SITE HAS A ROW. A call to `acrossTenants(` in a source file under `src/` with no row
 *      in the ledger is a violation naming the file and the line. This is the ratchet.
 *   2. EVERY ROW HAS ITS CALL SITE. A row whose file carries no such call is a violation too, which is
 *      the direction a hand-maintained list never fails in: it is how a ledger outlives the sweep it
 *      was written for and becomes a list of permissions nobody can account for.
 *   3. EVERY ROW CARRIES BOTH FIELDS. A `reason` that is empty or missing, or a `pr` that is empty,
 *      missing or not shaped like a reference, is a violation. The shape is deliberately loose, an
 *      `owner/repo#number` or a bare `#number` or a URL, because what varies between hosts is the
 *      forge and not the fact that somebody reviewed it.
 *   4. THE DECLARATION IS READ BY THE AST AND NOT BY A TEXT MATCH. A scan that matched the string
 *      `acrossTenants(` would count this file's own docblock, which names the spelling in order to
 *      explain it, and it would count a commented-out call. This repository has paid for that lesson
 *      twice: `check-carried-diff.mjs`'s rule 5 judges reason words by token stream for the same
 *      reason, and `active_tenant_scope_mint.spec.ts` reads assertions off the parse tree because a
 *      text scan for `as ActiveTenantScope` matched the invariant's own prose.
 *   5. THE MINT'S OWN MODULE IS NOT A CALL SITE. `models/across_tenants.ts` DECLARES the function, so
 *      its own definition is not a sweep, and the exclusion is the declaring file by path rather than
 *      a pattern. A second file declaring a function of the same name would be a call site here,
 *      which is the right answer: there is one `acrossTenants` in this package and it is that one.
 *
 * Run: `node scripts/check-backoffice-sweeps.mjs [--package <dir>]`
 *      `node scripts/check-backoffice-sweeps.mjs --self-test`
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** The published sweep, which is the one name this gate counts. */
export const SWEEP = 'acrossTenants'

/** Where the ledger lives inside the package it governs. */
export const LEDGER = 'backoffice-sweeps.ledger.json'

/**
 * The module that DECLARES the sweep, which is therefore not a call site.
 *
 * A constant here and not a row in the ledger, for the reason `check-platform-sessions.mjs` gives
 * about its own `MINT`: a choke declared in a data file can be moved by editing data, and this one
 * moves only by editing the gate.
 */
export const DECLARING_MODULE = 'src/models/across_tenants.ts'

/** One path spelling, so a row from the ledger and a path from disk compare. */
const norm = (p) => String(p).split('\\').join('/').replace(/^\.\//, '')

/**
 * Is this reference shaped like one somebody can follow?
 *
 * Loose on purpose about the FORGE. What varies between deployments is where review happens, not the
 * fact of it, so a `owner/repo#123`, a bare `#123` and a URL all pass, while an empty string, a
 * sentence and a bare number do not. A bare number is refused because `"pr": "412"` reads as a
 * reference and is indistinguishable from a count, a version or a ticket id.
 *
 * A RECORD OF THIS BUNDLE IS THE FOURTH FORM, added 2026-11-05 with sol's own first sweep, and it is
 * the only one of the four this function can VERIFY. The first three were written on 2026-11-03 for a
 * satellite whose sweeps would arrive through a forge. Sol's own first sweep did not: this repository
 * has no pushed branch and no pull request on any commit, so the three accepted forms left exactly
 * one way to clear rule 3, which was to type a plausible number for a pull request that does not
 * exist. That is the fabrication `check-isthmus-pillar.mjs` refuses in its own docblock about copied
 * rows, and a gate whose only green path is a fabrication is worse than one rule fewer.
 *
 * So a `design/sol-build/<RECORD>.md` path passes, and unlike the other three it is HELD AGAINST
 * DISK by rule 3's caller: a record that does not exist is red. Section 7's decision 3 asked for
 * something "checkable later by somebody else", and in this repository a dated record a reader can
 * open is more checkable than a number this function admits without ever resolving it. The weaker
 * three stay, because a satellite's sweep really is reviewed in a forge and refusing that would be
 * this gate deciding where other people review code.
 */
export function looksLikeReference(value) {
  if (typeof value !== 'string') return false
  const text = value.trim()
  if (text.length === 0) return false
  if (/^https?:\/\/\S+$/.test(text)) return true
  if (/^[\w.-]+\/[\w.-]+#\d+$/.test(text)) return true
  if (/^#\d+$/.test(text)) return true
  if (recordReferenceOf(text) !== undefined) return true
  return false
}

/**
 * The record path a reference names, or `undefined` when it names none.
 *
 * It is a separate function from {@link looksLikeReference} because rule 3 needs both answers: is
 * this shaped like a reference at all, and if it is a record, does that record exist. Folding the
 * disk read in here would make a pure shape test do IO and would give the three forge forms a
 * verification they cannot have.
 *
 * The anchor suffix a record reference may carry is accepted and stripped, because
 * `check-crossrefs.mjs` rule 4 admits the same spelling in prose and a reviewer following the
 * reference wants the section.
 */
export function recordReferenceOf(value) {
  if (typeof value !== 'string') return undefined
  const text = value.trim().split('#')[0]
  if (!/^design\/sol-build\/[\w.-]+\.md$/.test(text)) return undefined
  return text
}

/**
 * Every call to the sweep in one source text, read off the parse tree.
 *
 * It matches a bare `acrossTenants(...)` and a member call `sol.acrossTenants(...)`, because a host
 * importing the namespace reaches it the second way and a scan that saw only the first would miss
 * every such caller. It does NOT match a declaration of the same name, so the declaring module's own
 * `export function acrossTenants` is not a hit and rule 5's exclusion is about imports rather than
 * about the definition.
 */
export function sweepCalls(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const hits = []
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)
          ? callee.name.text
          : undefined
      if (name === SWEEP) {
        hits.push({ line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 })
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return hits
}

/** Every `.ts` file under `dir`, relative to the package root. */
function sources(packageDir) {
  const out = []
  const walk = (abs) => {
    if (!existsSync(abs)) return
    for (const entry of readdirSync(abs)) {
      const full = join(abs, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if (entry.endsWith('.ts')) out.push(norm(relative(packageDir, full)))
    }
  }
  walk(join(packageDir, 'src'))
  return out.sort()
}

/** Judge one package: the five rules over its sources and its ledger. */
export function judge(packageDir) {
  const violations = []
  const ledgerPath = join(packageDir, LEDGER)
  if (!existsSync(ledgerPath)) {
    return {
      violations: [
        {
          rel: LEDGER,
          says:
            `the package carries no ${LEDGER}. ISO-03's ratchet is a declared ledger and a count: ` +
            `without the file there is nothing for a new sweep to be measured against, so the gate ` +
            `refuses rather than reporting that zero sweeps are undeclared`,
        },
      ],
      counted: 0,
      rows: 0,
    }
  }

  let ledger
  try {
    ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
  } catch (error) {
    return {
      violations: [{ rel: LEDGER, says: `is not readable JSON: ${error.message}` }],
      counted: 0,
      rows: 0,
    }
  }
  const rows = ledger.sweeps && typeof ledger.sweeps === 'object' ? ledger.sweeps : {}

  // Rules 1, 4 and 5: every call site, read off the AST, with the declaring module excluded.
  const found = new Map()
  for (const rel of sources(packageDir)) {
    if (rel === DECLARING_MODULE) continue
    const hits = sweepCalls(readFileSync(join(packageDir, rel), 'utf8'), rel)
    if (hits.length > 0) found.set(rel, hits)
  }

  let counted = 0
  for (const [rel, hits] of found) {
    counted += hits.length
    if (!(rel in rows)) {
      violations.push({
        rel,
        says:
          `calls ${SWEEP} at line ${hits.map((h) => h.line).join(', ')} and ${LEDGER} declares ` +
          `nothing for it. A cross-tenant sweep is a decision somebody made: add a row with the ` +
          `reason it exists and the pull request that reviewed it`,
      })
    }
  }

  // Rule 2: every row has its call site, which is the direction a hand-written list never fails in.
  for (const rel of Object.keys(rows)) {
    if (found.has(rel)) continue
    violations.push({
      rel,
      says:
        `has a row in ${LEDGER} and calls ${SWEEP} nowhere. A row that outlived its sweep is a ` +
        `permission nobody can account for, so the list only shrinks: delete the row`,
    })
  }

  // Rule 3: both fields, on every row that has a call site.
  for (const [rel, row] of Object.entries(rows)) {
    if (!found.has(rel)) continue
    const reason = row && typeof row === 'object' ? row.reason : undefined
    if (typeof reason !== 'string' || reason.trim().length === 0) {
      violations.push({ rel, says: `has a ${LEDGER} row with no reason. The reason is what a reviewer reads beside the count` })
    }
    const pr = row && typeof row === 'object' ? row.pr : undefined
    // THE RECORD FORM IS HELD AGAINST DISK AND THE FORGE FORMS ARE NOT, which is the asymmetry
    // `looksLikeReference` argues for: a record is in this repository, so "does it exist" is a
    // question this gate can answer, and a pull request on somebody else's forge is not.
    const record = recordReferenceOf(pr)
    if (record !== undefined && !existsSync(join(ROOT, record))) {
      violations.push({
        rel,
        says:
          `has a ${LEDGER} row citing ${record}, and no such record exists. A reference this gate ` +
          `can resolve is the one form of it worth having, so a record that is not there is red ` +
          `rather than a reference nobody checked`,
      })
    } else if (!looksLikeReference(pr)) {
      violations.push({
        rel,
        says:
          `has a ${LEDGER} row whose pr is ${JSON.stringify(pr)}, which is not shaped like a ` +
          `reference. Section 7's decision 3 asks for one beside the reason because a reason is ` +
          `written once by the author and a reference is checkable later by somebody else: write ` +
          `owner/repo#123, #123 or a URL`,
      })
    }
  }

  return { violations, counted, rows: Object.keys(rows).length }
}

function main(argv) {
  const at = argv.indexOf('--package')
  const packages = at >= 0 ? [resolve(argv[at + 1])] : [join(ROOT, 'packages', 'sol')]
  let total = 0
  for (const packageDir of packages) {
    const { violations, counted, rows } = judge(packageDir)
    console.log(
      `${norm(relative(ROOT, packageDir)) || packageDir}: ${counted} cross-tenant sweep call ` +
        `site(s) over ${rows} ledgered file(s)`
    )
    for (const violation of violations) {
      console.log(`VIOLATION  ${violation.rel}  ${violation.says}`)
    }
    total += violations.length
  }
  if (total > 0) {
    console.log(
      `check-backoffice-sweeps: ${total} violation(s). A sweep reads every tenant's rows that its ` +
        `session's grants admit, so ISO-03 makes it a call with a reason and a reviewed row rather ` +
        `than a comment somebody wrote.`
    )
    process.exit(1)
  }
  console.log(`check-backoffice-sweeps: ISO-03's ratchet holds over ${packages.length} package(s)`)
}

function selfTest() {
  let cases = 0
  const failures = []
  const say = (what, ok, detail = '') => {
    cases += 1
    if (ok) console.log(`ok   ${what}`)
    else failures.push(`${what}${detail ? ` (${detail})` : ''}`)
  }

  // ---- The reader, which is rule 4 ------------------------------------------------------------
  say('a bare call is a hit', sweepCalls(`const r = await acrossTenants(M, trx, 'why')`).length === 1)
  say(
    'a member call is a hit, which is how a namespace importer reaches it',
    sweepCalls(`const r = await sol.acrossTenants(M, trx, 'why')`).length === 1
  )
  say(
    'a commented-out call is NOT a hit, which a text scan cannot tell',
    sweepCalls(`// const r = await acrossTenants(M, trx, 'why')`).length === 0
  )
  say(
    'the spelling inside a docblock is NOT a hit, which is this gate own prose',
    sweepCalls(`/** names acrossTenants( in order to explain it */\nexport const x = 1`).length === 0
  )
  say(
    'a declaration of the name is NOT a call',
    sweepCalls(`export function acrossTenants(m, t, r) { return [m, t, r] }`).length === 0
  )
  say(
    'a string containing the name is NOT a hit',
    sweepCalls(`const hint = 'call acrossTenants(Model, trx, reason)'`).length === 0
  )
  say('two calls in one file are two hits', sweepCalls(`acrossTenants(A, t, 'a')\nacrossTenants(B, t, 'b')`).length === 2)
  say(
    'the line number is the call site line',
    sweepCalls(`const a = 1\n\nacrossTenants(M, t, 'x')`)[0]?.line === 3,
    JSON.stringify(sweepCalls(`const a = 1\n\nacrossTenants(M, t, 'x')`))
  )

  // ---- The reference shape, which is rule 3 ---------------------------------------------------
  for (const [value, want, why] of [
    ['arcoders/lasagna#412', true, 'owner/repo#number'],
    ['#412', true, 'a bare reference'],
    ['https://github.com/arcoders/lasagna/pull/412', true, 'a URL'],
    ['design/sol-build/WAVE-4-2026-11-04-the-close-and-the-round.md', true, 'a record of this bundle'],
    [
      'design/sol-build/WAVE-4-2026-11-04-the-close-and-the-round.md#finding-3',
      true,
      'a record with an anchor',
    ],
    ['design/ai-rebuild/README.md', false, 'a document of another bundle'],
    ['design/sol-build/06-isolation.md', true, 'a numbered document, which the shape test admits'],
    ['412', false, 'a bare number, which reads as a count or a version'],
    ['', false, 'empty'],
    ['reviewed by the team', false, 'a sentence'],
    [undefined, false, 'absent'],
    [412, false, 'a number and not a string'],
  ]) {
    say(`reference: ${why} is ${want ? 'accepted' : 'refused'}`, looksLikeReference(value) === want, JSON.stringify(value))
  }

  // ---- A built package, with each rule planted ------------------------------------------------
  const scratch = mkdtempSync(join(tmpdir(), 'sol-sweeps-'))
  try {
    const pkg = join(scratch, 'pkg')
    const write = (rel, text) => {
      const abs = join(pkg, rel)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, text)
    }
    const ledger = (sweeps) => write(LEDGER, JSON.stringify({ sweeps }, null, 2))

    write(DECLARING_MODULE, `export function ${SWEEP}(m, t, r) { return [m, t, r] }`)
    write('src/clean.ts', 'export const x = 1\n')
    ledger({})
    let out = judge(pkg)
    say('the negative fixture: no sweep and no row holds', out.violations.length === 0, JSON.stringify(out.violations))
    say('and the declaring module own definition is not counted', out.counted === 0, `${out.counted}`)

    write('src/reports/monthly.ts', `import { ${SWEEP} } from '@sol'\nexport const r = ${SWEEP}(M, trx, 'monthly usage')\n`)
    out = judge(pkg)
    say(
      'rule 1: a sweep with no row is a violation',
      out.violations.some((v) => v.rel === 'src/reports/monthly.ts' && v.says.includes('declares')),
      JSON.stringify(out.violations)
    )
    say('and it is counted', out.counted === 1, `${out.counted}`)

    ledger({ 'src/reports/monthly.ts': { reason: 'monthly usage report across tenants', pr: 'arcoders/lasagna#412' } })
    out = judge(pkg)
    say('a complete row clears it', out.violations.length === 0, JSON.stringify(out.violations))

    ledger({ 'src/reports/monthly.ts': { reason: 'monthly usage report', pr: '' } })
    out = judge(pkg)
    say(
      'rule 3: a row with no reference is a violation',
      out.violations.some((v) => v.says.includes('not shaped like a')),
      JSON.stringify(out.violations)
    )

    // THE RECORD FORM, IN BOTH DIRECTIONS, because it is the only one of the four this gate resolves
    // and a form accepted on its shape alone would be the fabrication it was added to avoid. The
    // existing record is this bundle's own, so these two cases read the real repository rather than
    // the fixture, which is what the rule does in production too.
    ledger({
      'src/reports/monthly.ts': {
        reason: 'monthly usage report',
        pr: 'design/sol-build/NO-SUCH-RECORD-2026-11-05.md',
      },
    })
    out = judge(pkg)
    say(
      'rule 3: a row citing a record that does not exist is a violation',
      out.violations.some((v) => v.says.includes('no such record exists')),
      JSON.stringify(out.violations)
    )

    ledger({
      'src/reports/monthly.ts': {
        reason: 'monthly usage report',
        pr: 'design/sol-build/WAVE-4-2026-11-04-the-close-and-the-round.md',
      },
    })
    out = judge(pkg)
    say(
      'rule 3 null mutant: a row citing a record that does exist is green',
      out.violations.length === 0,
      JSON.stringify(out.violations)
    )

    ledger({ 'src/reports/monthly.ts': { reason: '  ', pr: '#412' } })
    out = judge(pkg)
    say(
      'rule 3: a row with a blank reason is a violation',
      out.violations.some((v) => v.says.includes('no reason')),
      JSON.stringify(out.violations)
    )

    ledger({
      'src/reports/monthly.ts': { reason: 'monthly usage report', pr: '#412' },
      'src/reports/gone.ts': { reason: 'a sweep that left', pr: '#1' },
    })
    out = judge(pkg)
    say(
      'rule 2: a row whose sweep is gone is a violation, so the list only shrinks',
      out.violations.some((v) => v.rel === 'src/reports/gone.ts' && v.says.includes('nowhere')),
      JSON.stringify(out.violations)
    )

    // Rule 5, from the other side: a SECOND module declaring the name is a call site, because there
    // is one sweep in this package and a second declaration is not it.
    ledger({ 'src/reports/monthly.ts': { reason: 'monthly usage report', pr: '#412' } })
    write('src/shadow.ts', `export function ${SWEEP}(m, t, r) { return [m, t, r] }\nexport const used = ${SWEEP}(M, trx, 'x')\n`)
    out = judge(pkg)
    say(
      'rule 5: a second module calling its own copy is still a call site',
      out.violations.some((v) => v.rel === 'src/shadow.ts'),
      JSON.stringify(out.violations)
    )
    rmSync(join(pkg, 'src/shadow.ts'))

    rmSync(join(pkg, LEDGER))
    out = judge(pkg)
    say(
      'a package with no ledger REFUSES rather than reporting zero undeclared',
      out.violations.some((v) => v.rel === LEDGER && v.says.includes('carries no')),
      JSON.stringify(out.violations)
    )

    write(LEDGER, '{ not json')
    out = judge(pkg)
    say(
      'a malformed ledger REFUSES rather than skipping rows',
      out.violations.some((v) => v.says.includes('not readable JSON')),
      JSON.stringify(out.violations)
    )

    // ---- The real package, which is the case that finds things ---------------------------------
    const real = join(ROOT, 'packages', 'sol')
    if (existsSync(join(real, 'src'))) {
      const realOut = judge(real)
      say('real: packages/sol holds ISO-03 ratchet', realOut.violations.length === 0, JSON.stringify(realOut.violations))
      say(
        'real: the declaring module is where ISO-03 anchor puts it',
        existsSync(join(real, DECLARING_MODULE)),
        DECLARING_MODULE
      )
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-backoffice-sweeps --self-test: ${cases} case(s), ${failures.length} failure(s)`)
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
