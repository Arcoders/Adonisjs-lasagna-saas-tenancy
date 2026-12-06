import { test } from '@japa/runner'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  declaredCommandName,
  declaredDescription,
  readManifest,
} from '../../../../../sol/tests/helpers/command_manifest.js'

/**
 * Every row of this package's `commands.json` names a module that exists and a class that agrees
 * with it.
 *
 * WHY THE SATELLITE OWES THIS WITNESS AND NOT ONLY THE KERNEL. `./commands` is a MODULE entry
 * rather than a barrel entry: its exports target is `main.ts`, ace's loader, which finds a command
 * by reading this manifest and importing the row's `filePath`. Measured on 2026-12-06, that makes
 * the manifest the ONLY thing in this repository that reaches the command module at all. No
 * `export *` line names it, because rule 5 of `scripts/check-barrel-covers-modules.mjs` admits a
 * module entry precisely on the footing that it has no barrel to forget a module; no golden shows
 * it, because the entry's report is `main.ts`'s two functions; and `tsc` is content with a module
 * nothing imports. So a wrong row here is a command no host can run, with every gate in the tree
 * green.
 *
 * THAT IS NOT A HYPOTHESIS, it is what shipped one package over. Every ace command the AI satellite
 * published failed to load: `filePath` resolves against the manifest's own directory and all six
 * rows carried a bare filename while the modules lived two directories away, so each one resolved
 * to a file that does not exist. The convention here is sol's, the manifest sitting beside the
 * modules it names, which is why a bare filename is the correct spelling in this package and the
 * defect in that one.
 *
 * THE READERS ARE SOL'S, from `tests/helpers/command_manifest.ts`, which is where they moved when
 * this file was written. A second copy of the description parser is the weaker-second-reader shape
 * this bundle refuses, and that parser is one this repository has already had to correct once.
 */
const HERE = dirname(fileURLToPath(import.meta.url))
const COMMANDS_DIR = resolve(HERE, '..', '..', '..', '..', 'src', 'commands')

const manifest = () => readManifest(COMMANDS_DIR)

const sourceOf = (filePath: string) => join(COMMANDS_DIR, filePath.replace(/\.js$/, '.ts'))

test.group('compliance command manifest', () => {
  test('the manifest has rows, so a parse that silently emptied it is red', ({ assert }) => {
    // THE FLOOR IS THE HALF A PER-ROW LOOP CANNOT GIVE. Every assertion below sits inside a loop
    // over the rows, so a manifest that parsed to an empty array would pass all of them while this
    // package published an entry that lists no command.
    assert.isAtLeast(manifest().length, 1)
  })

  test('every row names a module that exists in src/commands', ({ assert }) => {
    for (const row of manifest()) {
      assert.isTrue(
        existsSync(sourceOf(row.filePath)),
        `${row.commandName} names ${row.filePath}, and ${sourceOf(row.filePath)} does not exist. ` +
          `main.ts resolves filePath against the manifest's own directory, so a row naming a module ` +
          `anywhere else resolves to a file that is not there and the command fails to load.`
      )
    }
  })

  test("every row's commandName matches the class it names", ({ assert }) => {
    for (const row of manifest()) {
      // A ROW WHOSE MODULE IS NOT THERE IS THE CASE ABOVE, and skipping it here is what a plant
      // measured: pointing one row at a file that does not exist reddened FOUR of these five cases,
      // because this loop and the next read the source and died of ENOENT. A case that fails by
      // crashing reports a defect it cannot name, which is what `CLAUDE.md` says about a mutant
      // dying by something other than its own oracle, so each case below fails for its own reason.
      if (!existsSync(sourceOf(row.filePath))) continue
      // THE TWO SPELLINGS ARE THE REAL SUBJECT. A row whose module exists and whose `commandName`
      // disagrees with the class's own is worse than a missing file: ace lists the manifest's name
      // and dispatches through the class, so the command an operator types and the command that
      // runs are two different strings and neither side is obviously the wrong one.
      assert.equal(
        declaredCommandName(readFileSync(sourceOf(row.filePath), 'utf-8')),
        row.commandName,
        `${row.filePath} declares a commandName the manifest does not carry`
      )
    }
  })

  test("every row's description matches the class it names", ({ assert }) => {
    const drift: string[] = []
    const unparsed: string[] = []
    for (const row of manifest()) {
      if (!existsSync(sourceOf(row.filePath))) continue
      const declared = declaredDescription(readFileSync(sourceOf(row.filePath), 'utf-8'))
      if (declared.kind === 'unparsed') unparsed.push(row.commandName)
      else if (declared.value !== row.description) {
        drift.push(`${row.commandName}: manifest "${row.description}" vs class "${declared.value}"`)
      }
    }
    // THE TWO LISTS ARE ASSERTED SEPARATELY, because one mutant that reddens both attributes its
    // failure to neither: a parser that stopped matching would empty `drift` and fill `unparsed`,
    // which is a defect in the reader, and a real disagreement fills `drift` alone.
    assert.deepEqual(
      unparsed,
      [],
      `this spec could not find a description declaration in those commands, which is a defect in ` +
        `its own reader and not a finding about the manifest`
    )
    assert.deepEqual(
      drift,
      [],
      `the manifest's copy is what \`node ace list\` prints and the class's is what \`--help\` ` +
        `prints, so a disagreement tells an operator two different things about one command`
    )
  })

  test('every command module in src/commands has a row', ({ assert }) => {
    // THE OTHER DIRECTION, which is the half a row-by-row walk never fails in: a command carried
    // into this package and never registered is published by nobody and runs for no host, and it is
    // the half that matters most while the wave is still landing rows one at a time. `main.ts` is
    // the loader rather than a command and declares no `commandName`, which is the same test sol's
    // non-command modules pass.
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
