import { test } from '@japa/runner'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import AiActionLedger from '../../../src/tools/action_ledger.js'

const BOOT = new URL('../../../src/boot/', import.meta.url)

interface CommandRow {
  readonly commandName: string
  readonly filePath: string
  readonly description?: string
}

function manifest(): CommandRow[] {
  const raw = readFileSync(fileURLToPath(new URL('commands.json', BOOT)), 'utf8')
  return (JSON.parse(raw) as { commands: CommandRow[] }).commands
}

/**
 * Every ace command this package publishes can actually be LOADED.
 *
 * THIS EXISTS BECAUSE NONE OF THEM COULD, measured on 2026-11-15 while T7 was adding the
 * seventh. `src/boot/main.ts` resolves a row with `new URL(command.filePath,
 * import.meta.url)`, so the path is relative to `src/boot/`, and all six shipped rows
 * carried a BARE FILENAME (`ai_audit_verify.js`) while the modules live in
 * `src/audit/commands/` and `src/compliance/commands/`. Resolved, every one of them
 * pointed at `build/src/boot/<name>.js`, which does not exist, so `getCommand` returned a
 * failed import for all six.
 *
 * Nothing could notice. The manifest is hand-maintained data, `commands.json` is copied
 * into the build by a `cpSync` in the build script, and no spec opened it: the one place
 * that could have caught it was a test that resolves a path, and there was none. A
 * published surface whose only reader is a framework at runtime is exactly where this
 * bundle expects to find an R4.
 */
test.group('every published ace command resolves to a module that exists', () => {
  test('each filePath resolves, relative to src/boot/, onto a real source module', ({ assert }) => {
    const rows = manifest()
    // Anti-inert first: an empty manifest would satisfy every assertion below.
    assert.isAbove(rows.length, 0)

    const missing: string[] = []
    for (const row of rows) {
      // The manifest names the BUILT file; the source is the same path with `.ts`, which
      // is what a repository check can see without a build having run.
      const source = fileURLToPath(new URL(row.filePath.replace(/\.js$/, '.ts'), BOOT))
      if (!existsSync(source)) missing.push(`${row.commandName} -> ${row.filePath}`)
    }
    assert.deepEqual(
      missing,
      [],
      'a filePath that resolves to nothing is a command the framework cannot import, and ' +
        'the failure surfaces only when somebody runs it'
    )
  })

  test('a bare filename is refused, because that is the shape that shipped broken', ({
    assert,
  }) => {
    // Held as its own rule rather than left to the case above, because the two fail for
    // different reasons: a bare filename resolves INTO `src/boot/`, so the day somebody
    // puts a command module there the path would exist and the convention would be
    // ambiguous again, with five of its neighbours wrong.
    const bare = manifest().filter((row) => !row.filePath.includes('/'))
    assert.deepEqual(
      bare.map((row) => row.commandName),
      [],
      'filePath is resolved against src/boot/, so it must name the module relative to it'
    )
  })

  test('the action-ledger sweep is in the manifest, and its method has a caller', ({ assert }) => {
    // T7's other half. `sweepExpired` shipped with no caller anywhere, which was
    // survivable while the rows were only a spent-token fence and stopped being so when
    // the replay hand-back made a settled row carry a person's data until it is gone.
    const names = manifest().map((row) => row.commandName)
    assert.include(names, 'tenant:ai:actions:sweep')
    // And the method it calls is still on the class, so the command cannot be the only
    // thing left after a rename.
    assert.isFunction(AiActionLedger.prototype.sweepExpired)
  })
})
