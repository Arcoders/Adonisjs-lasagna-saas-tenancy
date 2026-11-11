import { test } from '@japa/runner'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AI_EMBEDDINGS_TABLE } from '../../../src/config/constants.js'

/**
 * The install sections have to say which tables the satellite publishes, in both
 * directions and on every surface a host reads.
 *
 * Written because the pages said the opposite. Both `docs/guides/satellites/ai.md`
 * and `packages/ai/README.md` carried "There is no `migration:run` step in this
 * release; the AI satellite publishes no migrations yet" while six stubs shipped
 * in `stubs/migrations/` and two more in `tenant_migrations/`, and the guide told
 * the reader to run `node ace migration:run` twice, a thousand lines further down.
 * A host following either install section got a satellite whose audit chain,
 * action ledger, checkpoints and vector store have no tables, which surfaces as a
 * fail-closed refusal on the first request rather than as a missing migration.
 *
 * Nothing was watching, because the docs guards in this package all pin things the
 * code EXPORTS (guards, codes, metric families, config keys) and a migration is a
 * file in a directory. A file in a directory is exactly what drifts.
 *
 * Both directions matter and they fail differently. A table with no row is the
 * expensive one: the host never runs it and the feature is dead on arrival. A row
 * for a table nobody publishes is cheaper but reads as a broken install, because
 * `migration:run` will never create it.
 *
 * The two PLACEMENTS are checked separately and deliberately. The backoffice
 * tables and the per-tenant table need different commands, and a page that
 * documents only the first sends the reader away believing they are finished --
 * which is how the false "none in a tenant's own" sentence read before this guard
 * existed to contradict it.
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const GUIDE = join(HERE, '../../../../../docs/guides/satellites/ai.md')
const README = join(HERE, '../../../README.md')
const STUBS = join(HERE, '../../../stubs/migrations')
const TENANT_MIGRATIONS = join(HERE, '../../../tenant_migrations')

/**
 * Every backoffice table the shipped stubs CREATE, derived from the directory.
 *
 * The name is read from the `createTable(...)` ARGUMENT, resolving `this.tableName`
 * back to the class property, rather than from the property alone: a stub that
 * inlines the name (`createTable('ai_prompt_cache', ...)`) declares no property,
 * and reading only the property made such a stub publish an undocumented table
 * with the guard green. Alter stubs contribute nothing -- they add columns to a
 * table that is already listed, and a row per alter would make an install section
 * into a changelog.
 */
function publishedBackofficeTables(): string[] {
  const names = new Set<string>()
  for (const file of readdirSync(STUBS).filter((name) => name.endsWith('.stub'))) {
    const source = readFileSync(join(STUBS, file), 'utf8')
    const declared = /(?:protected|public|private)?\s*tableName\s*=\s*'([a-z0-9_]+)'/.exec(
      source
    )?.[1]
    for (const match of source.matchAll(/createTable\(\s*(this\.tableName|'([a-z0-9_]+)')/g)) {
      const name = match[2] ?? declared
      if (name !== undefined) names.add(name)
    }
  }
  return [...names].sort()
}

/**
 * Every table the per-tenant migrations create.
 *
 * These are raw SQL (a `vector(N)` column is not something the schema builder
 * expresses), so the name arrives through a module constant. The constant is
 * imported rather than re-parsed, and the directory is then asked whether it still
 * creates it: that way deleting or renaming the migration fails here instead of
 * leaving the guard comparing two empty lists.
 */
function publishedTenantTables(): string[] {
  const sources = readdirSync(TENANT_MIGRATIONS)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => readFileSync(join(TENANT_MIGRATIONS, name), 'utf8'))
    .join('\n')
  const creates = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?\$\{(\w+)\}/gi
  const viaConstant = [...sources.matchAll(creates)].map((m) => m[1])
  const names = new Set<string>()
  // The only constant this package builds a per-tenant table from. Resolved from
  // the real export, so renaming the table moves this guard with it.
  if (viaConstant.includes('table') || viaConstant.includes('AI_EMBEDDINGS_TABLE')) {
    if (sources.includes('AI_EMBEDDINGS_TABLE')) names.add(AI_EMBEDDINGS_TABLE)
  }
  for (const m of sources.matchAll(
    /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z][a-z0-9_]*)\b/gi
  )) {
    names.add(m[1]!)
  }
  return [...names].sort()
}

/**
 * The section of a page under an exact `## Install` heading LINE.
 *
 * Anchored on the whole line, not on its text: `indexOf('## Install')` also matches
 * `## Installation`, so a rename to any heading that merely starts with the old one
 * would leave this guard reading a section it no longer names -- the same silent
 * blindness the I5 guard was fixed for, one level up.
 */
function installSection(markdown: string): string | null {
  const start = markdown.search(/^## Install$/m)
  if (start === -1) return null
  const rest = markdown.slice(start + 1)
  const end = rest.search(/^## /m)
  return end === -1 ? markdown.slice(start) : markdown.slice(start, start + 1 + end)
}

/**
 * Backticked identifiers in the first column of the section's tables.
 *
 * Any snake_case identifier, not only `ai_`-prefixed ones. The prefix is a naming
 * convention rather than the property under test, and hardcoding it made the guard
 * blind on one side (a phantom row for a non-`ai_` table was never inspected) and
 * unsatisfiable on the other (a genuinely published table without the prefix could
 * never be documented).
 */
function documentedTables(section: string): string[] {
  const names: string[] = []
  for (const line of section.split('\n')) {
    const match = /^\|\s*`([a-z][a-z0-9_]*)`\s*\|/.exec(line.trim())
    if (match) names.push(match[1]!)
  }
  return names.sort()
}

const SURFACES = [
  { label: 'docs/guides/satellites/ai.md', path: GUIDE },
  { label: 'packages/ai/README.md', path: README },
]

test.group('docs: the migrations the AI satellite publishes are documented', () => {
  test('both install sections still exist to be read', ({ assert }) => {
    for (const surface of SURFACES) {
      assert.isNotNull(
        installSection(readFileSync(surface.path, 'utf8')),
        `${surface.label}: the install section was renamed; this guard reads it by heading and would otherwise match nothing and pass`
      )
    }
    assert.isAbove(
      publishedBackofficeTables().length,
      0,
      'no create stub was found in stubs/migrations, so this guard is comparing two empty lists'
    )
    assert.isAbove(
      publishedTenantTables().length,
      0,
      'no per-tenant migration creates a table, so the per-tenant half of this guard is comparing two empty lists'
    )
  })

  test('every table a migration creates has a row in the guide', ({ assert }) => {
    const section = installSection(readFileSync(GUIDE, 'utf8')) ?? ''
    const documented = documentedTables(section)
    for (const table of [...publishedBackofficeTables(), ...publishedTenantTables()]) {
      assert.include(
        documented,
        table,
        `the satellite publishes '${table}' and the guide's install section does not list it, so a host has no reason to run the migration that creates it`
      )
    }
  })

  test('every table the guide lists is really published', ({ assert }) => {
    const published = [...publishedBackofficeTables(), ...publishedTenantTables()]
    const section = installSection(readFileSync(GUIDE, 'utf8')) ?? ''
    for (const table of documentedTables(section)) {
      assert.include(
        published,
        table,
        `the guide's install section lists '${table}' and no migration creates it, so 'migration:run' will never produce it`
      )
    }
  })

  test('a stated count matches the number of tables actually published', ({ assert }) => {
    // The count is prose beside a table this guard derives, so it is exactly the
    // kind of number that goes stale the next time a table lands. `ai_doc_counts`
    // does not cover it: that spec pins numbers written next to "invariants",
    // "vectors" and "guards", and this one sits next to "tables".
    const section = installSection(readFileSync(GUIDE, 'utf8')) ?? ''
    const WORDS: Record<string, number> = { One: 1, Two: 2, Three: 3, Four: 4, Five: 5, Six: 6 }
    const stated = /^(\w+) tables? land in the shared \*\*backoffice\*\*/m.exec(section)?.[1]
    assert.isDefined(stated, 'the guide no longer states how many backoffice tables land')
    assert.equal(
      WORDS[stated!],
      publishedBackofficeTables().length,
      `the guide says "${stated}" backoffice tables and the stubs create ${publishedBackofficeTables().length}`
    )
  })

  test('both surfaces name the per-tenant step, not just the backoffice one', ({ assert }) => {
    // The failure this catches is the one the wrong prose caused: a reader runs
    // the backoffice migration, reads that the install is done, and discovers the
    // missing per-tenant relation one tenant at a time in production.
    for (const surface of SURFACES) {
      const section = installSection(readFileSync(surface.path, 'utf8')) ?? ''
      assert.include(
        section,
        'migration:run',
        `${surface.label}: the install section never tells the host to create the backoffice tables`
      )
      assert.include(
        section,
        'tenant:migrate',
        `${surface.label}: the satellite publishes per-tenant migrations and the install section never says to run them`
      )
    }
  })

  test('the retired "publishes no migrations" claim cannot come back on any surface', ({
    assert,
  }) => {
    // Pinned as a sentence on BOTH surfaces. The bidirectional checks would not
    // catch its return on their own: it is prose, it names no table, and it can sit
    // happily beside a correct table. It was true on neither page and it survived
    // on the README after the guide was corrected, which is why this iterates.
    for (const surface of SURFACES) {
      assert.notMatch(
        readFileSync(surface.path, 'utf8'),
        /publishes no migrations/i,
        `${surface.label}: the AI satellite publishes migrations; this claim was wrong for several waves while the same page told the reader to run migration:run`
      )
    }
  })
})
