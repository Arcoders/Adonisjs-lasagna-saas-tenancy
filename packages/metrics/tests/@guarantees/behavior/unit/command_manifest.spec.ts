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
 * WHY THIS PACKAGE OWES THE WITNESS A SECOND TIME, when the compliance satellite already carries one
 * over the same readers. `./commands` is a MODULE entry: its exports target is `main.ts`, ace's
 * loader, which finds a command by reading this manifest and importing the row's `filePath`. That
 * makes the manifest the ONLY thing in this repository that reaches a command module at all. No
 * `export *` line names it, no golden shows it, and `tsc` is content with a module nothing imports,
 * so a wrong row here is a command no host can run with every gate in the tree green. The readers
 * are shared, in `packages/sol/tests/helpers/command_manifest.ts`, and the DATA is not: the manifest
 * is this package's and so is the witness over it.
 *
 * AND THIS IS THE FIRST MANIFEST IN THE TREE WITH TWO ROWS, which is what makes the last case below
 * worth more here than it was there. sol's manifest has thirty-odd rows and the compliance
 * satellite's has one, where "every module has a row" cannot fail for a module landing beside the
 * only one there is. Two rows is where a second command can be carried, built, published and
 * forgotten: it compiles, it ships in the tarball, and nothing a host types reaches it.
 *
 * THE DEFECT IS NOT A HYPOTHESIS. Every ace command the AI satellite published failed to load:
 * `filePath` resolves against the manifest's own directory and all six rows carried a bare filename
 * while the modules lived two directories away. The convention here is sol's and the compliance
 * satellite's, the manifest sitting beside the modules it names, which is why a bare filename is the
 * correct spelling in this package and the defect in that one.
 *
 * WHAT IT DOES NOT HOLD, named rather than implied, and it is the same residue the compliance copy
 * leaves. A row's `flags` and `args` are what `node ace list` and `--help` print, and nothing here
 * compares them with the decorators the class carries, so a manifest that advertises a switch the
 * class ignores reads correctly. Holding that would mean a reader that locates each decorator and
 * the property it decorates, and a COUNT of decorators is not that: counting is the mistake
 * `check-ai-invariant-18.mjs` shipped, where a plant kept the count at one and left the gate green.
 * The cheap end of it is that ace itself refuses an unknown switch, so an advertised flag that does
 * not exist fails at the first operator who types it.
 */
const HERE = dirname(fileURLToPath(import.meta.url))
const COMMANDS_DIR = resolve(HERE, '..', '..', '..', '..', 'src', 'commands')

const manifest = () => readManifest(COMMANDS_DIR)

const sourceOf = (filePath: string) => join(COMMANDS_DIR, filePath.replace(/\.js$/, '.ts'))

test.group('metrics command manifest', () => {
  test('the manifest carries both rows, so a parse that silently emptied it is red', ({
    assert,
  }) => {
    // THE FLOOR IS THE HALF A PER-ROW LOOP CANNOT GIVE. Every assertion below sits inside a loop
    // over the rows, so a manifest that parsed to an empty array would pass all of them while this
    // package published a loader that lists no command. The floor is TWO rather than one, because
    // this package departs two command rows and the wave landed both in one commit.
    assert.isAtLeast(manifest().length, 2)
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
      // measured in the compliance copy: pointing one row at a file that does not exist reddened
      // four cases at once, because each loop read the source and died of ENOENT. A case that fails
      // by crashing reports a defect it cannot name.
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
    // which is a defect in the reader, and a real disagreement fills `drift` alone. The rollup's
    // description is declared across two lines joined with `+`, which is the form that reader had
    // to be corrected for once already.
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
    // THE OTHER DIRECTION, which is the half a row-by-row walk never fails in and which has teeth
    // here for the first time: a command carried into this package and never registered is
    // published by nobody and runs for no host. `main.ts` is the loader rather than a command and
    // declares no `commandName`, which is the same test sol's non-command modules pass.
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
