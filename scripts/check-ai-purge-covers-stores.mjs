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
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { readTrackedFiles } from './lib/tracked-files.mjs'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const NAME = 'check-ai-purge-covers-stores'

const STUBS_DIR = join(ROOT, 'packages', 'ai', 'stubs', 'migrations')
const COMPLIANCE = join(ROOT, 'packages', 'ai', 'src', 'compliance', 'ai_compliance_service.ts')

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

/**
 * The reviewed decision for each REDIS key family, on exactly the same terms.
 *
 * Redis is the half this guard could not see, and the gap was the shape of the next
 * defect rather than a hypothetical one. Tables are discovered from migration stubs,
 * which means a store that keeps its state in Redis registered with nothing at all:
 * `PurgeStepName` could gain a member, lose a caller, or never gain one, and the
 * discovery half would still report a clean sweep of the tables it does see. The
 * satellite keeps conversation memory, companion sessions and every cached response
 * in Redis, so "the stores this guard covers" and "the stores an erasure must reach"
 * were two different sets.
 *
 * A family is a namespace declared as a constant, which is how this package already
 * writes them, and the granularity is deliberately the declared constant rather than
 * a whole prefix tree: `ai:cmp:tomb` is a separate decision from `ai:cmp:s` precisely
 * because the tombstone is armed BY the purge and must survive it, and a coverage map
 * that lumped them together would have recorded the opposite of what the code does.
 */
const REDIS_COVERAGE = {
  'ai:idem': {
    kind: 'purged',
    step: 'epoch',
    note: 'includes every semantic-cache entry: both ride this namespace under the epoch segment',
  },
  'ai:idem:sem': {
    kind: 'purged',
    step: 'epoch',
    note: 'the similarity index: the recent shareable questions as vectors, filed under the SAME epoch segment as the answers they point at. It is derived from the questions it indexes, so an erasure has to reach it, and it rides the epoch rather than a namespace of its own precisely so that reaching it is not a second thing every purge path has to remember',
  },
  'ai:idem:epoch': {
    kind: 'survives',
    why: 'the rotation pointer the purge itself writes. Deleting it would restore the default epoch and make every pre-purge entry reachable again, which is the exact opposite of erasing them',
  },
  'ai:mem': { kind: 'purged', step: 'memory' },
  'ai:cmp:s': { kind: 'purged', step: 'companion' },
  'ai:cmp:t': { kind: 'purged', step: 'companion' },
  'ai:cmp:l': { kind: 'purged', step: 'companion' },
  'ai:cmp:tomb': {
    kind: 'survives',
    why: 'the erasure high-water mark, armed by the purge and depended on by it. Sweeping it would leave in-flight writes free to land behind the sweep, which is why companionTenantScanPatterns lists three families and not four',
  },
  'ai:cmp:ch': {
    kind: 'survives',
    why: 'a pub/sub channel name rather than a stored key. Redis holds no data for a channel with no subscriber, so an erasure has nothing here to remove and deleting the name is not a thing that exists',
  },
  'ai:purge:lock': {
    kind: 'survives',
    why: "the purge's own per-tenant dedup lock, written and released by the purge itself and carrying no tenant data beyond the id. Erasing it mid-run is how a second purge would start on top of the first",
  },
}

function run() {
  const problems = []

  /**
   * Every Redis namespace the package DECLARES, as `<constant name> -> <prefix>`.
   *
   * Discovered from `const NAME = 'ai:…'` across the AI sources rather than read out of
   * one file, because two of them do not live in `constants.ts`: the idempotency prefix
   * and its epoch key are module-local to `gateway/idempotency.ts`. A discovery that
   * only read the constants file would have reported a clean sweep while missing the
   * namespace that holds every cached response, which is the failure mode this whole
   * guard exists to refuse.
   */
  function discoverRedisFamilies(files) {
    const found = new Map()
    for (const { path, source } of files) {
      for (const match of source.matchAll(/\bconst\s+(\w+)\s*=\s*'(ai:[a-z0-9_:]*)'/g)) {
        found.set(match[2], { constant: match[1], path })
      }
    }
    return found
  }

  /**
   * Redis keys BUILT in source, so a namespace nobody declared cannot hide.
   *
   * The signal is a template literal that starts with `ai:` and interpolates something:
   * that is a key being assembled out of a bare string instead of out of a declared
   * prefix. It separates cleanly from the other things that say `ai:` in this package,
   * which are resilience labels (`label: 'ai:chat'`, no interpolation) and HKDF salts
   * (`'lasagna-ai:…'`, which does not start with the namespace).
   *
   * Without this half the coverage map would only ever be as complete as the
   * declarations, and the first store to skip declaring one would be invisible in
   * exactly the way a Redis store already was.
   */
  function discoverUndeclaredKeys(files, declared) {
    const out = []
    for (const { path, source } of files) {
      const lines = source.split('\n')
      for (const [index, line] of lines.entries()) {
        if (line.trim().startsWith('*') || line.trim().startsWith('//')) continue
        for (const match of line.matchAll(/`(ai:[a-z0-9_:]*):\$\{/g)) {
          const built = match[1]
          const covered = [...declared.keys()].some(
            (prefix) => built === prefix || built.startsWith(`${prefix}:`)
          )
          if (!covered) out.push({ path, line: index + 1, prefix: built })
        }
      }
    }
    return out
  }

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

  // ---- The Redis half, on the same terms as the tables above. -------------------
  const aiSources = readTrackedFiles(ROOT, {
    subject: 'ai sources (redis key families)',
    dirs: ['packages/ai/src'],
  })
  const families = discoverRedisFamilies(aiSources)
  if (families.size === 0) {
    problems.push(
      `no Redis key namespaces found in packages/ai/src. An empty target set is a violation, ` +
        `not a pass: it is what a renamed constant or a changed declaration shape looks like`
    )
  }

  for (const [prefix, { constant, path }] of families) {
    if (!Object.hasOwn(REDIS_COVERAGE, prefix)) {
      problems.push(
        `${path} declares the Redis namespace '${prefix}' (${constant}) and REDIS_COVERAGE in ` +
          `this guard says nothing about it. Decide: record { kind: 'purged', step } naming the ` +
          `PurgeStepName that sweeps it, or { kind: 'survives', why } saying why an erasure ` +
          `leaves it. A store in Redis outlives the tenant exactly the way a backoffice row does`
      )
    }
  }
  for (const prefix of Object.keys(REDIS_COVERAGE)) {
    if (!families.has(prefix)) {
      problems.push(
        `REDIS_COVERAGE names '${prefix}', which no constant declares any more. Remove the entry`
      )
    }
  }

  for (const [prefix, entry] of Object.entries(REDIS_COVERAGE)) {
    if (!families.has(prefix)) continue
    if (entry.kind === 'survives') {
      if (typeof entry.why !== 'string' || entry.why.trim().length < 40) {
        problems.push(
          `the Redis namespace '${prefix}' is marked as surviving a purge with no real reason ` +
            `written down`
        )
      }
      continue
    }
    if (!new RegExp(`'${entry.step}'`).test(compliance)) {
      problems.push(
        `the Redis namespace '${prefix}' claims purge step '${entry.step}', which is not a PurgeStepName`
      )
      continue
    }
    for (const [label, body] of [
      ['purgeTenant', purgeTenantBody],
      ['autoPurge', autoPurgeBody],
    ]) {
      if (body !== null && !body.includes(`'${entry.step}'`)) {
        problems.push(
          `the Redis namespace '${prefix}' claims purge step '${entry.step}', but ${label} never ` +
            `runs it. Redis is not carried away by the tenant schema drop, so a key here outlives ` +
            `the tenant unless a step deletes it by name`
        )
      }
    }
  }

  for (const { path, line, prefix } of discoverUndeclaredKeys(aiSources, families)) {
    problems.push(
      `${path}:${line}: builds the Redis key '${prefix}:…' out of a bare string rather than a ` +
        `declared namespace constant, so no coverage decision exists for it and this guard ` +
        `cannot see it. Declare it as a constant and give it a REDIS_COVERAGE entry`
    )
  }

  if (problems.length > 0) {
    console.error(`${NAME}: FAILED`)
    for (const p of problems) console.error(`  - ${p}`)
    process.exit(1)
  }

  const purged = Object.values(COVERAGE).filter((e) => e.kind === 'purged').length
  const redisPurged = Object.values(REDIS_COVERAGE).filter((e) => e.kind === 'purged').length
  console.log(
    `${NAME}: OK (${tables.size} backoffice table(s) created by stubs; ${purged} purged in both ` +
      `paths, ${tables.size - purged} surviving with a written reason. ${families.size} Redis ` +
      `namespace(s) declared; ${redisPurged} purged in both paths, ` +
      `${families.size - redisPurged} surviving with a written reason).`
  )
}

// Run only when invoked directly, not when imported. The eighteen sibling guards this one was
// carried beside all carry this line; these two did not, so importing them ran the whole scan.
// `check-generators-honour-check.mjs` imports every module under scripts/ and requires silence.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
