#!/usr/bin/env node
/**
 * Every backoffice table the AI satellite creates is either PURGED or knowingly
 * SURVIVES. Nothing is allowed to be neither.
 *
 * This exists because the third option is what actually happens. `AiActionLedger`
 * shipped a `purgeTenant` whose own docblock called it "the purge seam", and it
 * had no caller for its entire life: `tenant:ai:purge` never ran it, every purge
 * summary reported `ok`, and a tenant erasure left the rows behind. Nothing could
 * notice, because the purge enumerated its stores by hand and a hand-written list
 * cannot miss what was never added to it.
 *
 * `backoffice` is the schema where that matters most. It is SHARED, so unlike a
 * tenant schema it is not carried away by `tenant:purge-expired`: a row keyed by
 * `tenant_id` there outlives the tenant exactly the way a Redis key does, and
 * forever, unless something deletes it by name.
 *
 * So the tables are DISCOVERED from the published migration stubs rather than
 * listed here, an empty discovery is a violation rather than a pass (the lesson
 * `check-ai-invariant-5` was rewritten for), and the coverage map below is checked
 * in BOTH directions: a table with no entry fails, and an entry naming no table
 * fails as stale. A `purged` entry does not merely assert a good intention either
 * — the step it names must exist in `PurgeStepName` and must actually appear in
 * both purge paths.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const NAME = 'check-ai-purge-covers-stores'

const STUBS_DIR = join(ROOT, 'packages', 'ai', 'stubs', 'migrations')
const COMPLIANCE = join(ROOT, 'packages', 'ai', 'src', 'services', 'ai_compliance_service.ts')

/**
 * The reviewed decision for each backoffice table, and the only place it is made.
 *
 * `purged` names the `PurgeStepName` that deletes it. `survives` is the deliberate
 * opposite and needs a reason in writing, because "we forgot" and "it must stay"
 * look identical from the outside once the rows are still there.
 */
const COVERAGE = {
  ai_audit_logs: {
    kind: 'survives',
    why: 'the hash-chained attribution log is non-PII evidence that something happened, and erasure of personal data must not destroy the tamper-evident record. Documented in commands.md as intentional',
  },
  ai_audit_checkpoints: {
    kind: 'survives',
    why: 'archive anchors for the chain above; they exist to prove the chain was not rewritten, so removing them would defeat the chain they anchor',
  },
  ai_audit_replication_checkpoints: {
    kind: 'survives',
    why: 'off-site anchors for the same chain, and the record of how far replication got. Same reasoning',
  },
  ai_action_ledger: {
    kind: 'purged',
    step: 'action_ledger',
  },
  ai_extraction_feedback: {
    kind: 'purged',
    step: 'feedback',
  },
}

const problems = []

/**
 * The backoffice tables CREATED by the published stubs.
 *
 * A stub counts only when it both names a table and creates it in `backoffice`;
 * the alter stubs name a table without creating one, and a comment that merely
 * quotes a table name must not register as a create. That last distinction is the
 * one `check-ai-invariant-5` had to be rewritten for.
 */
function discoverTables() {
  const found = new Map()
  for (const file of readdirSync(STUBS_DIR).sort()) {
    if (!file.endsWith('.stub')) continue
    const src = readFileSync(join(STUBS_DIR, file), 'utf8')
    const declared = /protected\s+tableName\s*=\s*'([^']+)'/.exec(src)
    if (declared === null) continue
    const table = declared[1]
    // The DDL, not a mention of it: `withSchema('backoffice').createTable(`.
    const creates = /withSchema\(\s*'backoffice'\s*\)\s*\.\s*createTable\(/.test(src)
    if (creates) found.set(table, file)
  }
  return found
}

const tables = discoverTables()
if (tables.size === 0) {
  problems.push(
    `no backoffice create stubs found under packages/ai/stubs/migrations. An empty target ` +
      `set is a violation, not a pass: it is what a renamed file or a changed DDL shape ` +
      `looks like, and it would let this guard report OK having checked nothing`
  )
}

const compliance = readFileSync(COMPLIANCE, 'utf8')

/** The body of one method on the compliance service, for "does this step actually run here". */
function methodBody(name, until) {
  const from = compliance.indexOf(`async ${name}(`)
  if (from < 0) return null
  const to = compliance.indexOf(`async ${until}(`, from)
  return compliance.slice(from, to < 0 ? undefined : to)
}

const purgeTenantBody = methodBody('purgeTenant', 'purgeUser')
const autoPurgeBody = methodBody('autoPurge', '#run')
if (purgeTenantBody === null) problems.push('ai_compliance_service.ts has no purgeTenant method')
if (autoPurgeBody === null) problems.push('ai_compliance_service.ts has no autoPurge method')

// Both directions. A table with no decision is the failure this guard is for; an
// entry naming no table is a decision about something that no longer exists, and
// leaving it would slowly turn the map back into the hand-written list it replaced.
for (const [table, file] of tables) {
  if (!Object.hasOwn(COVERAGE, table)) {
    problems.push(
      `${file} creates backoffice.${table} and COVERAGE in this guard says nothing about it. ` +
        `Decide: add a purge step and record it as { kind: 'purged', step }, or record ` +
        `{ kind: 'survives', why } saying why a tenant erasure leaves it behind`
    )
  }
}
for (const table of Object.keys(COVERAGE)) {
  if (!tables.has(table)) {
    problems.push(
      `COVERAGE names backoffice.${table}, which no stub creates any more. Remove the entry`
    )
  }
}

for (const [table, entry] of Object.entries(COVERAGE)) {
  if (!tables.has(table)) continue
  if (entry.kind === 'survives') {
    if (typeof entry.why !== 'string' || entry.why.trim().length < 40) {
      problems.push(
        `backoffice.${table} is marked as surviving a purge with no real reason written down`
      )
    }
    continue
  }
  // A `purged` claim has to be true of the code, not just of this file.
  if (!new RegExp(`'${entry.step}'`).test(compliance)) {
    problems.push(
      `backoffice.${table} claims purge step '${entry.step}', which is not a PurgeStepName`
    )
    continue
  }
  for (const [label, body] of [
    ['purgeTenant', purgeTenantBody],
    ['autoPurge', autoPurgeBody],
  ]) {
    if (body !== null && !body.includes(`'${entry.step}'`)) {
      problems.push(
        `backoffice.${table} claims purge step '${entry.step}', but ${label} never runs it. ` +
          `${label === 'autoPurge' ? 'The tenant schema drop does not reach backoffice, so a row here outlives the tenant unless the lifecycle path deletes it too' : 'A declared step that no path runs is exactly how the action ledger went un-purged for its whole life'}`
      )
    }
  }
}

if (problems.length > 0) {
  console.error(`${NAME}: FAILED`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}

const purged = Object.values(COVERAGE).filter((e) => e.kind === 'purged').length
console.log(
  `${NAME}: OK (${tables.size} backoffice table(s) created by stubs; ${purged} purged in both ` +
    `paths, ${tables.size - purged} surviving with a written reason).`
)
