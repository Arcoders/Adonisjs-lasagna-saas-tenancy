import { test } from '@japa/runner'
import { readFileSync, readdirSync } from 'node:fs'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Every row of `commands.json` names a module that exists and a class that agrees with it.
 *
 * WHY THIS SPEC EXISTS, AND IT IS NOT WRM-05's SUBJECT. It lands with `sol:audit:harden` because
 * adding a thirtieth row to hand-maintained data that nothing opens would be the symptom fix, and the
 * defect class is on the record one package over: the AI rebuild's tools rail found that EVERY ace
 * command that package published failed to load, because `filePath` is resolved against the
 * manifest's own directory and all six rows carried a bare filename while the modules lived two
 * directories away, so each resolved to a file that does not exist. Nothing could notice, because the
 * manifest is hand-maintained data no spec opened, and sol's own rows were in exactly that position
 * until this file.
 *
 * SOL'S ROWS HAPPEN TO BE CORRECT TODAY, which is worth saying because this spec is green on the day
 * it lands. The difference from the AI package is luck rather than care: sol's `commands.json` sits in
 * `src/commands/` beside the modules it names, so a bare filename resolves, and the AI's sat in
 * `src/boot/`. A spec that is green because the arrangement is right is the only kind that can go red
 * when somebody changes the arrangement.
 *
 * IT READS THE SOURCE TEXT AND DOES NOT IMPORT THE MODULES, WHICH IS A MEASUREMENT AND NOT A
 * PREFERENCE. The first cut of this file imported each one to compare `commandName` against the row,
 * and every import threw `TypeError: Cannot read properties of undefined (reading 'booted')` from
 * `@adonisjs/lucid/services/db`, which runs `await app.booted(...)` at module scope. Every command in
 * this package value-imports that service, so NO unit spec in this tree can import an ace command at
 * all: that is the class `DECISION-2026-10-01-cross-entry-class.md` measured as EGR-06 going red on
 * `/jobs`, `/observability` and `/health`, and the reason `designated_roles_check.ts` resolves the
 * same service lazily inside its own body. So the comparison is over the declaration's TEXT, which is
 * weaker than an import in one way worth naming: a class that computed its `commandName` rather than
 * declaring it as a literal would be invisible here. None does, and a scan cannot make that true.
 *
 * WHAT IT CANNOT REACH AT ALL, said because the gap is the integration tier's and not this file's: no
 * spec here can construct a command, so nothing in this repository has ever RUN one. `sol:audit:harden`
 * included. That is the sharpest instance of what the missing tier costs that this wave has produced
 * outside the engine probes.
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const COMMANDS_DIR = resolve(HERE, '..', '..', '..', '..', 'src', 'commands')

interface ManifestRow {
  readonly commandName: string
  readonly filePath: string
  readonly description: string
}

function manifest(): readonly ManifestRow[] {
  const raw = readFileSync(join(COMMANDS_DIR, 'commands.json'), 'utf-8')
  return JSON.parse(raw).commands as readonly ManifestRow[]
}

/** The `static readonly commandName = '...'` a command class declares, or `undefined`. */
function declaredCommandName(source: string): string | undefined {
  return /static\s+readonly\s+commandName\s*=\s*'([^']+)'/.exec(source)?.[1]
}

/**
 * The `static readonly description` a command class declares, as one string.
 *
 * "I COULD NOT PARSE IT" IS ITS OWN ANSWER AND NOT A DISAGREEMENT, which the first cut of this
 * function got wrong in the direction that reads as a finding. It matched single-quoted parts only,
 * so three commands whose description is written in DOUBLE quotes came back `undefined` and were
 * reported as drift against a manifest that agreed with them perfectly. Folding "no description
 * found" into "the descriptions differ" is the R6 shape this repository counts instances of, one
 * instrument deep, so the two are separate members now and the caller says which it got.
 *
 * It reads the declaration's TEXT because no spec in this tree can import a command module at all:
 * every one value-imports `@adonisjs/lucid/services/db`, which runs `await app.booted(...)` at module
 * scope and throws in a bare process.
 */
type DescriptionParse =
  | { readonly kind: 'found'; readonly value: string }
  | { readonly kind: 'unparsed' }

function declaredDescription(source: string): DescriptionParse {
  const match =
    /static\s+readonly\s+description\s*=\s*([\s\S]*?)\n\s*(?:static|@|declare|async|\})/.exec(
      source
    )
  if (match === null || match[1] === undefined) return { kind: 'unparsed' }
  // A description is one literal or several joined with `+` across lines, in either quote style, so
  // it reduces to the concatenation of its quoted parts.
  const parts = [...match[1].matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((m) =>
    (m[1] ?? m[2] ?? '').replace(/\\(['"])/g, '$1')
  )
  return parts.length === 0 ? { kind: 'unparsed' } : { kind: 'found', value: parts.join('') }
}

test.group('sol command manifest', () => {
  test('the manifest has rows, so a parse that silently emptied it is red', ({ assert }) => {
    // THE FLOOR IS THE HALF A PER-ROW LOOP CANNOT GIVE. Every assertion below is inside a loop over
    // the rows, so a manifest that parsed to an empty array would pass all of them, which is the
    // shape `check-evidence-corpus.mjs` rule 9 exists for one instrument over.
    assert.isAtLeast(manifest().length, 30)
  })

  test('every row names a module that exists in src/commands', ({ assert }) => {
    for (const row of manifest()) {
      const source = join(COMMANDS_DIR, row.filePath.replace(/\.js$/, '.ts'))
      assert.isTrue(
        existsSync(source),
        `${row.commandName} names ${row.filePath}, and ${source} does not exist. main.ts resolves ` +
          `filePath against the manifest's own directory, so a row naming a module anywhere else ` +
          `resolves to a file that is not there and the command fails to load.`
      )
    }
  })

  test("every row's commandName matches the class it names", ({ assert }) => {
    for (const row of manifest()) {
      const source = readFileSync(join(COMMANDS_DIR, row.filePath.replace(/\.js$/, '.ts')), 'utf-8')
      // THE TWO SPELLINGS ARE THE REAL SUBJECT. A row whose module exists and whose `commandName`
      // disagrees with the class's own is worse than a missing file: ace lists the manifest's name
      // and dispatches through the class, so the command an operator types and the command that runs
      // are two different strings and neither side is obviously the wrong one.
      assert.equal(
        declaredCommandName(source),
        row.commandName,
        `${row.filePath} declares a commandName the manifest does not carry`
      )
    }
  })

  test("every row's description matches the class it names", ({ assert }) => {
    // IT COLLECTS EVERY DISAGREEMENT RATHER THAN FAILING AT THE FIRST, which this case earned on its
    // first run: `backoffice:setup` disagreed, and a per-row `assert` would have reported that one and
    // said nothing about the other twenty-nine, so the repair would have been one re-run per row.
    const drift: string[] = []
    const unparsed: string[] = []
    for (const row of manifest()) {
      const source = readFileSync(join(COMMANDS_DIR, row.filePath.replace(/\.js$/, '.ts')), 'utf-8')
      const declared = declaredDescription(source)
      if (declared.kind === 'unparsed') unparsed.push(row.commandName)
      else if (declared.value !== row.description) {
        drift.push(`${row.commandName}: manifest "${row.description}" vs class "${declared.value}"`)
      }
    }
    // THE TWO LISTS ARE ASSERTED SEPARATELY, because one mutant that reddens both attributes its
    // failure to neither: a parser that stopped matching would empty `drift` and fill `unparsed`,
    // which is a defect in this spec, and a real disagreement fills `drift` alone.
    assert.deepEqual(
      unparsed,
      [],
      `this spec could not find a description declaration in those commands, which is a defect in ` +
        `its own reader and not a finding about the manifest`
    )
    assert.deepEqual(
      drift,
      [],
      `the manifest's copy is what \`node ace list\` prints and the class's is what \`--help\` prints, ` +
        `so a disagreement tells an operator two different things about one command`
    )
  })

  test('every command module in src/commands has a row', ({ assert }) => {
    // THE OTHER DIRECTION, which is the half a row-by-row walk never fails in: a command written and
    // never registered is published by nobody and runs for no host. `migration_task_error.ts` is the
    // precedent for a module here that is not a command and says so in its own docblock, so the test
    // is simply whether the source declares a `commandName`.
    const registered = new Set(manifest().map((row) => row.filePath.replace(/\.js$/, '.ts')))
    for (const name of readdirSync(COMMANDS_DIR)) {
      if (!name.endsWith('.ts') || registered.has(name)) continue
      const declared = declaredCommandName(readFileSync(join(COMMANDS_DIR, name), 'utf-8'))
      assert.isUndefined(
        declared,
        `${name} declares commandName ${String(declared)} and no row of commands.json names it, ` +
          `so no host can run it.`
      )
    }
  })
})
