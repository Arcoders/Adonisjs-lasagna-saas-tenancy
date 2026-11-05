#!/usr/bin/env node
/**
 * Refuses a relation name that belongs to a DEPARTED package from appearing in sol's code.
 *
 * WHY THIS EXISTS, and it is one measured defect rather than a principle. Until 2026-11-05 the
 * shipped `enable_rls_backoffice_isolation.stub` carried a hand-written `TABLES` array of eight
 * relation names and told an operator to edit it. Seven of the eight had LEFT with their satellite
 * packages (`tenant_brandings`, `tenant_feature_flags`, `tenant_metrics`, `tenant_metrics_monthly`,
 * `tenant_plans`, `tenant_webhooks`, `tenant_webhook_deliveries`), so the loop skipped them on every
 * host and the file read as protection it was not providing. Finding 3 of the round of 2026-11-04 is
 * that sentence. Nothing in this repository could see it: the names are strings, the loop is correct,
 * and a missing table is not a compile error.
 *
 * THE SUBJECT IS DERIVED AND NEVER WRITTEN HERE, which is the whole reason this gate can be trusted
 * about a boundary that moves. `CARRY-MANIFEST.md` decided all 368 files of the frozen package one by
 * one, and 62 of them carry the verdict `departs` with the destination package named beside them.
 * The ones whose source is `stubs/migrations/create_<relation>_table.stub` name a RELATION and its
 * owner, so the pair falls out of a table a generator owns and a gate already holds. A hand-written
 * list of departed relations here would be the very shape this gate refuses, one directory up.
 *
 * WHAT IT IS NOT ABOUT, said out loud because the distinction is the difference between a control and
 * a name taboo. PROSE is not the subject. A docblock that explains which satellite owns a relation is
 * documentation doing its job, and a rule that pushed such a sentence from one side of a line to the
 * other would be the fourth finding of the ISO-08 round repeating: a rule that moves prose is a name
 * taboo and not a control. Only a literal in CODE counts, and the comment stripper is the same shape
 * `check-no-hardcoded-backoffice.mjs` uses for the same reason. On the day this landed the real tree
 * held 2 code hits and 12 prose mentions, and counting the prose would have buried the two.
 *
 * WHAT IT CANNOT SEE, which is a named limit and not a gap to be discovered later. Billing and SSO
 * left the old monorepo BEFORE the carry was taken, so no row of `CARRY-MANIFEST.md` names them and
 * no relation of theirs is derivable here. `tenant_sso_configs` is in `secret_at_rest.ts` today and
 * this gate is silent about it. That is the honest size of a subject derived from the carry: it holds
 * the boundary the carry drew and says nothing about the one drawn before it.
 *
 * AND IT DID NOT FIND MORE THAN A READER DID, which is worth recording because this repository's
 * record is the opposite. The two code hits it reports were both found by hand first. What it buys is
 * not discovery, it is that the count cannot rise without a row somebody wrote a reason in.
 *
 * Run:  node scripts/check-departed-relations.mjs
 *       node scripts/check-departed-relations.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

/** The manifest the subject is derived from. A generator owns it and a gate already holds it. */
export const MANIFEST = 'design/sol-build/CARRY-MANIFEST.md'

/** Where a declared hit is written, in the shape every other ledger in this package has. */
export const LEDGER = 'packages/sol/departed-relations.ledger.json'

/**
 * How many departed relations the manifest must yield, held in BOTH directions.
 *
 * Equality and not a minimum, for the reason `CAMPAIGN_FLOOR` is: a manifest edit that drops a
 * departing row would shrink this gate's subject silently, and a subject that can quietly become
 * empty is the shape `check-evidence-corpus.mjs` rule 9 exists for. Raising or lowering it is part of
 * the diff that changes the carry, which is a thing that should be hard to do by accident.
 */
export const DEPARTED_FLOOR = 8

/** Read the departing rows and derive `(relation, package)` from the migration stubs among them. */
export function departedRelationsOf(manifest) {
  const found = new Map()
  for (const line of manifest.split('\n')) {
    if (!line.includes('| departs |')) continue
    const relation = line.match(/create_([a-z_]+)_table\.stub/)
    const owner = line.match(/@adonisjs-lasagna\/([a-z-]+)/)
    if (relation && owner) found.set(relation[1], owner[1])
  }
  return found
}

/** Strip comments and docblocks, so prose naming a satellite's relation is not a hit. */
export function codeOf(text) {
  return text
    .split('\n')
    .map((line) => (/^\s*(\*|\/\/|\/\*)/.test(line) ? '' : line))
    .join('\n')
}

/** Every literal of a departed relation in `text`'s CODE, with its line. */
export function hitsIn(text, departed) {
  const code = codeOf(text).split('\n')
    const out = []
  for (const [relation, owner] of departed) {
    // A quoted literal only. An identifier that merely contains the name, such as a local called
    // `tenantPlansStorage`, is not a relation this file reaches and refusing it would be the taboo.
    const re = new RegExp(`['"\`]${relation}['"\`]`)
    code.forEach((line, index) => {
      if (re.test(line)) out.push({ relation, owner, line: index + 1, text: line.trim() })
    })
  }
  return out.sort((a, b) => a.line - b.line || a.relation.localeCompare(b.relation))
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'build' || entry.startsWith('.')) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

/** The files this gate reads: sol's TypeScript and every template it ships. */
export function subjectFiles(pkg) {
  return [
    ...walk(join(pkg, 'src')).filter((f) => f.endsWith('.ts')),
    ...walk(join(pkg, 'stubs')),
  ].sort()
}

export function judge({ manifest, files, ledger, floor = DEPARTED_FLOOR }) {
  const violations = []
  const departed = departedRelationsOf(manifest)

  if (departed.size !== floor) {
    violations.push(
      departed.size < floor
        ? `the manifest yields ${departed.size} departed relation(s) and the floor is ${floor}: a departing row has left, and this gate's subject shrank with it`
        : `the manifest yields ${departed.size} departed relation(s) and the floor is ${floor}: a package departed without raising DEPARTED_FLOOR, so the diff that moved the boundary did not add it to this gate`
    )
  }

  const declared = new Map(Object.entries(ledger ?? {}))
  const seen = new Set()

  for (const { path, text } of files) {
    for (const hit of hitsIn(text, departed)) {
      const key = `${path}#${hit.relation}`
      seen.add(key)
      const row = declared.get(key)
      if (row === undefined) {
        violations.push(
          `${path}:${hit.line} names "${hit.relation}", which left with @adonisjs-lasagna/${hit.owner}, and ${LEDGER} declares nothing for it. A relation sol does not own is one no host is guaranteed to have, so a loop over it skips on every host that did not install that package and the file reads as work it is not doing. Declare it with a reason and the condition that removes it, or stop naming it`
        )
        continue
      }
      if (typeof row.why !== 'string' || row.why.trim().length === 0) {
        violations.push(`${LEDGER}'s row for ${key} carries no reason, and a row without one is an exemption`)
      }
      if (typeof row.removedWhen !== 'string' || row.removedWhen.trim().length === 0) {
        violations.push(
          `${LEDGER}'s row for ${key} names no condition that removes it. A ledger whose rows cannot be retired is a list that only grows, which is the opposite of what every other ledger here is for`
        )
      }
    }
  }

  for (const key of declared.keys()) {
    if (!seen.has(key)) {
      violations.push(
        `${LEDGER} declares ${key} and this run found no such literal. A row that outlived the line it was written for is how an allowlist stops shrinking`
      )
    }
  }

  return { violations, departed, hits: seen.size }
}

function readPackage(pkg) {
  return subjectFiles(pkg).map((file) => ({
    path: relative(pkg, file).replace(/\\/g, '/'),
    text: readFileSync(file, 'utf8'),
  }))
}

function selfTest() {
  let cases = 0
  const failures = []
  const say = (what, ok, detail = '') => {
    cases++
    if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ''}`)
  }

  const MANIFEST_FIXTURE = [
    '| `stubs/migrations/create_tenant_webhooks_table.stub` | x | `@adonisjs-lasagna/webhooks` | unpublished | departs |  |  |',
    '| `stubs/migrations/create_tenant_plans_table.stub` | x | `@adonisjs-lasagna/quotas` | unpublished | departs |  |  |',
    '| `stubs/migrations/create_tenant_audit_logs_table.stub` | x | `packages/sol/stubs/...` | unpublished | carried |  |  |',
  ].join('\n')

  const departed = departedRelationsOf(MANIFEST_FIXTURE)
  say('reader: a departing migration stub yields its relation', departed.get('tenant_webhooks') === 'webhooks')
  say('reader: and a second one', departed.get('tenant_plans') === 'quotas')
  say('reader: a CARRIED row yields nothing, which is the whole point', !departed.has('tenant_audit_logs'))
  say('reader: the set is exactly the departing ones', departed.size === 2, JSON.stringify([...departed]))

  say(
    'reader: a quoted literal is a hit',
    hitsIn(`const t = 'tenant_webhooks'`, departed).length === 1
  )
  say(
    'reader: a docblock naming it is NOT a hit, because prose is not the subject',
    hitsIn(` * the webhooks satellite owns 'tenant_webhooks'`, departed).length === 0
  )
  say(
    'reader: a line comment naming it is not a hit either',
    hitsIn(`  // 'tenant_webhooks' lives in the satellite`, departed).length === 0
  )
  say(
    'reader: an identifier merely containing the name is not a hit',
    hitsIn(`const tenant_webhooksStorage = 1`, departed).length === 0
  )
  say('reader: a template literal counts', hitsIn('const t = `tenant_plans`', departed).length === 1)

  const clean = { manifest: MANIFEST_FIXTURE, files: [], ledger: {}, floor: 2 }
  say('judge: a tree naming nothing is clean', judge(clean).violations.length === 0)

  const undeclared = judge({
    ...clean,
    files: [{ path: 'src/x.ts', text: `const t = 'tenant_webhooks'` }],
  })
  say('judge: an UNDECLARED hit is red', undeclared.violations.some((v) => v.includes('declares nothing for it')))
  say('judge: and the refusal names the owner', undeclared.violations.some((v) => v.includes('@adonisjs-lasagna/webhooks')))

  const declaredOk = judge({
    ...clean,
    files: [{ path: 'src/x.ts', text: `const t = 'tenant_webhooks'` }],
    ledger: { 'src/x.ts#tenant_webhooks': { why: 'a reason', removedWhen: 'a condition' } },
  })
  say('judge: a declared hit with a reason and a condition is clean', declaredOk.violations.length === 0, JSON.stringify(declaredOk.violations))

  const noReason = judge({
    ...clean,
    files: [{ path: 'src/x.ts', text: `const t = 'tenant_webhooks'` }],
    ledger: { 'src/x.ts#tenant_webhooks': { removedWhen: 'a condition' } },
  })
  say('judge: a row with no reason is an exemption and is red', noReason.violations.some((v) => v.includes('carries no reason')))

  const noCondition = judge({
    ...clean,
    files: [{ path: 'src/x.ts', text: `const t = 'tenant_webhooks'` }],
    ledger: { 'src/x.ts#tenant_webhooks': { why: 'a reason' } },
  })
  say('judge: a row that can never be retired is red', noCondition.violations.some((v) => v.includes('names no condition')))

  const stale = judge({ ...clean, ledger: { 'src/gone.ts#tenant_plans': { why: 'r', removedWhen: 'c' } } })
  say('judge: a declared row with no literal left is red, so the ledger only shrinks', stale.violations.some((v) => v.includes('outlived the line')))

  say('judge: a subject under the floor is red', judge({ ...clean, floor: 3 }).violations.some((v) => v.includes('has left')))
  say('judge: a subject over the floor is red too', judge({ ...clean, floor: 1 }).violations.some((v) => v.includes('without raising DEPARTED_FLOOR')))

  // The real package, last, which is the case that found the two this gate landed with.
  const pkg = join(ROOT, 'packages', 'sol')
  const realLedger = existsSync(join(ROOT, LEDGER))
    ? JSON.parse(readFileSync(join(ROOT, LEDGER), 'utf8')).rows
    : {}
  const real = judge({
    manifest: readFileSync(join(ROOT, MANIFEST), 'utf8'),
    files: readPackage(pkg),
    ledger: realLedger,
  })
  say(
    `real: the package holds ${real.hits} declared hit(s) and no undeclared one`,
    real.violations.length === 0,
    JSON.stringify(real.violations)
  )

  console.log(`check-departed-relations --self-test: ${cases} case(s), ${failures.length} failure(s)`)
  for (const f of failures) console.log(`  FAIL ${f}`)
  return failures.length === 0
}

if (import.meta.main) {
  if (!process.versions.node.startsWith('24') || Number(process.versions.node.split('.')[1]) < 2) {
    console.error(
      `check-departed-relations: Node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Use >=24.2.0.`
    )
    process.exit(2)
  }

  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)

  const pkg = join(ROOT, 'packages', 'sol')
  const ledgerPath = join(ROOT, LEDGER)
  const ledger = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')).rows : {}
  const out = judge({
    manifest: readFileSync(join(ROOT, MANIFEST), 'utf8'),
    files: readPackage(pkg),
    ledger,
  })

  console.log(
    `packages/sol: ${out.departed.size} departed relation(s) derived from the carry, ${out.hits} declared hit(s)`
  )
  for (const v of out.violations) console.log(`VIOLATION  ${v}`)
  console.log(
    out.violations.length === 0
      ? 'check-departed-relations: sol names no relation it does not own, except where a row says why'
      : `check-departed-relations: ${out.violations.length} violation(s)`
  )
  process.exit(out.violations.length === 0 ? 0 : 1)
}
