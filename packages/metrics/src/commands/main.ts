// Ace's command loader, which is what the `./commands` entry publishes and what a host's
// `adonisrc.ts` imports. The body is byte-identical to `packages/sol/src/commands/main.ts`, to the
// compliance satellite's and to the AI satellite's, and it cannot be shared with any of them:
// `filePath` is resolved against `import.meta.url`, so a loader living in another package would look
// for this package's commands inside that one's build directory.
//
// THE ARGUMENT FOR THE ARRANGEMENT IS WRITTEN ONCE, in `packages/compliance/src/commands/main.ts`,
// which is the first satellite to publish this entry. What is specific here is the COUNT: this
// directory carries TWO command modules, so this is the first manifest in the tree where one row can
// be wrong while the other is right, and `tests/@guarantees/behavior/unit/command_manifest.spec.ts`
// is what holds both of them in both directions.
//
// And this directory carries no `index.ts`, on purpose. A module entry is admitted by rule 5 of
// `scripts/check-barrel-covers-modules.mjs` exactly because it has no barrel to forget a module, and
// a barrel the exports map publishes nowhere would be a door nothing reads. What reaches a command is
// the manifest beside this file, never an `export *`, which is also why these two modules need no
// named export beside their default binding: ace imports the default and nothing stars them.
import { readFile } from 'node:fs/promises'

let commandsMetaData: any[] | null = null

export async function getMetaData() {
  if (commandsMetaData) {
    return commandsMetaData
  }

  const commandsIndex = await readFile(new URL('./commands.json', import.meta.url), 'utf-8')
  commandsMetaData = JSON.parse(commandsIndex).commands

  return commandsMetaData
}

export async function getCommand(metaData: { commandName: string }) {
  const commands = await getMetaData()
  const command = commands!.find(({ commandName }) => metaData.commandName === commandName)
  if (!command) {
    return null
  }

  const { default: commandConstructor } = await import(
    new URL(command.filePath, import.meta.url).href
  )
  return commandConstructor
}
