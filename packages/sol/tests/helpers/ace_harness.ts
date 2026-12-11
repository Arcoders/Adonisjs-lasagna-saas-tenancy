import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { AceFactory } from '@adonisjs/core/factories/core/main'
import type { Kernel } from '@adonisjs/core/ace'

/**
 * The harness that lets a spec CONSTRUCT and RUN an ace command, which nothing in this repository
 * had ever done.
 *
 * ## WHY IT DID NOT EXIST, AND WHY THE REASON ON FILE IS STALE
 *
 * `tests/@guarantees/behavior/unit/command_manifest.spec.ts` reads each command's SOURCE TEXT and
 * says so in a docblock that calls the choice "a measurement and not a preference": its first cut
 * imported each module to compare `commandName` against the manifest row, and every import threw
 * `TypeError: Cannot read properties of undefined (reading 'booted')` from
 * `@adonisjs/lucid/services/db`, which runs `await app.booted(...)` at module scope. It concluded
 * that "every command in this package value-imports that service, so NO unit spec in this tree can
 * import an ace command at all".
 *
 * **THAT CONCLUSION IS FALSE TODAY AND IT WAS RE-MEASURED RATHER THAN ASSUMED.** Of the 34 command
 * modules, SIX static-import that service and 28 import cleanly in a bare process with no app at
 * all: `audit_harden`, `platform_designate`, `platform_revoke`, `platform_roster_add`,
 * `setup_backoffice` and `tenant_secrets_reencrypt` are the six. So the blanket statement held when
 * it was written and the tree moved underneath it, which is this repository's most frequent defect
 * in its own prose. `CLAUDE.md` is stale in the other direction: it says EGR-06 left only the
 * HARNESS in the way, which is true of 28 and false of 6.
 *
 * **AND THE SIX ARE REACHABLE HERE ANYWAY**, which is the point of booting a real app rather than
 * faking one. The throw is not that the module needs a database; it is that
 * `@adonisjs/core/services/app` has no application to hand out, so `app` is `undefined` and reading
 * `.booted` on it throws. An Ignitor-created application sets that global, so the service module
 * loads, and whether the command then WORKS is a question about its seams rather than about its
 * imports.
 *
 * ## WHAT IT IS NOT
 *
 * This is the unit tier and it touches no database. A command that reaches one does so through a
 * seam, and a spec binds that seam in the container, which is what `bind` is for. Nothing here
 * stubs a module, because the kernel already funnels every repository lookup through
 * `resolveTenantRepository`, whose default resolver IS `app.container`, so binding
 * `TENANT_REPOSITORY` to `MockTenantRepository` is the supported path rather than a trick.
 *
 * ## THE APP ROOT IS A TEMPORARY DIRECTORY AND THAT IS DELIBERATE
 *
 * An Ignitor needs an application root carrying an `adonisrc.ts`. Committing one under `tests/`
 * would put a file in this package that declares it to be an application, which it is not, and
 * would hand `tsc`, knip and every layout reader a fixture whose shape means something else. So the
 * root is written to a temp directory per kernel from the constant below, which keeps the content
 * reviewable in source while leaving nothing in the tree. `disposeAceKernels` removes them.
 */
const ADONISRC = `export default { typescript: true, commands: [], providers: [], preloads: [] }\n`

const roots: string[] = []

/** Every temp app root this process created, removed. Call it from a suite teardown. */
export function disposeAceKernels(): void {
  while (roots.length > 0) {
    const root = roots.pop()
    if (root !== undefined) rmSync(root, { recursive: true, force: true })
  }
}

function makeAppRoot(): URL {
  const root = mkdtempSync(join(tmpdir(), 'sol-ace-'))
  mkdirSync(join(root, 'config'), { recursive: true })
  writeFileSync(join(root, 'adonisrc.ts'), ADONISRC)
  writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module' }))
  roots.push(root)
  return pathToFileURL(`${root}/`)
}

/** What a spec may bind before the command runs: the app container, plus the app itself. */
export interface AceHarnessOptions {
  readonly bind?: (kernel: Kernel) => void | Promise<void>
}

/**
 * A booted ace kernel whose UI is in `raw` mode, so every line a command logs is readable.
 *
 * `raw` is what makes an assertion possible at all: in its default mode the renderer writes to the
 * real stdout and a spec can only observe that nothing threw, which is the shape this repository
 * calls an inert witness.
 */
export async function makeAceKernel(options: AceHarnessOptions = {}): Promise<Kernel> {
  const kernel = await new AceFactory().make(makeAppRoot())
  await kernel.app.init()
  await kernel.app.boot()
  kernel.ui.switchMode('raw')
  if (options.bind !== undefined) await options.bind(kernel)
  return kernel
}

/** One command's run: what it logged, what it exited with, and the instance for a closer look. */
export interface CommandRun<TCommand> {
  readonly exitCode: number | undefined
  readonly logs: readonly string[]
  readonly command: TCommand
  readonly kernel: Kernel
}

/**
 * Construct `CommandClass` with `argv` against a booted kernel, run it, and return what it did.
 *
 * It does NOT assert anything, because a harness that asserts decides what every spec may notice.
 *
 * `exitCode` IS RETURNED AS WRITTEN AND THAT BUYS LESS THAN THIS DOCBLOCK ONCE CLAIMED. It said that
 * "a command that never touches it leaves `undefined`", so folding that into 0 "would erase the
 * difference between succeeded and said nothing". The first half is false and
 * `commands/tenant_exec.spec.ts` is what refuted it, by asserting `undefined` and failing:
 * `BaseCommand.exec` runs `this.exitCode = this.exitCode ?? 0` on its success path and `?? 1` when
 * the body throws, so every command has a NUMBER before this function reads the field. The
 * distinction was collapsed one layer below the one that promised to keep it, which is the
 * absence-as-value shape read from the wrong end.
 *
 * So `undefined` is unreachable through `runCommand` today, and the union below stays for one honest
 * reason rather than a hopeful one: `BaseCommand.exitCode` is declared optional, so the compiler
 * cannot see ace's two assignments and a spec that reads the field must still narrow it. What a spec
 * may NOT do is read `undefined` as "the command said nothing", because it never means that here. A
 * command's own posture is therefore read from 0 against 1 and never from the absence, and the case
 * named above is what holds that if ace's normalisation ever moves.
 */
export async function runCommand<TCommand extends { exec(): Promise<unknown>; exitCode?: number }>(
  CommandClass: new (...args: never[]) => TCommand,
  argv: string[] = [],
  options: AceHarnessOptions = {}
): Promise<CommandRun<TCommand>> {
  const kernel = await makeAceKernel(options)
  const command = (await kernel.create(CommandClass as never, argv)) as TCommand
  await command.exec()
  return { exitCode: command.exitCode, logs: readLogs(kernel), command, kernel }
}

/**
 * The lines a kernel's raw renderer collected.
 *
 * The renderer stores a record per line and the message carries the level marker ace would have
 * coloured, for example `[ green(success) ] ...`, so a spec matching on text sees the level too.
 */
export function readLogs(kernel: Kernel): readonly string[] {
  const logger = kernel.ui.logger as unknown as { getLogs?: () => { message: string }[] }
  const logs = logger.getLogs?.() ?? []
  return logs.map((entry) => entry.message)
}

/** Whether any line a command logged contains `text`, which is the usual assertion. */
export const logged = (logs: readonly string[], text: string): boolean =>
  logs.some((line) => line.includes(text))
