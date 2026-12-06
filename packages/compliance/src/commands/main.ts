// Ace's command loader, which is what the `./commands` entry publishes and what a host's
// `adonisrc.ts` imports. The body is byte-identical to `packages/sol/src/commands/main.ts` and to
// the AI satellite's copy, and it cannot be shared with either: `filePath` is resolved against
// `import.meta.url`, so a loader living in another package would look for this package's commands
// inside that one's build directory.
//
// THAT RESOLUTION IS WHY THE THREE FILES SIT TOGETHER. `commands.json` and every module it names
// are in this directory beside the loader, so a row carries a bare filename and resolves. The AI
// satellite put its loader two directories above its command modules and shipped six rows that
// resolved to nothing, which is the defect `tests/@guarantees/behavior/unit/command_manifest.spec.ts`
// exists to make loud here.
//
// And this directory carries no `index.ts` on purpose. A module entry is admitted by rule 5 of
// `scripts/check-barrel-covers-modules.mjs` exactly because it has no barrel to forget a module,
// and a barrel the exports map publishes nowhere would be a door nothing reads. What reaches a
// command is the manifest below, never an `export *`, which is also why these modules need no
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
