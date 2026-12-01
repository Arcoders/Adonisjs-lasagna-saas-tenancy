/**
 * Wave 5's two new guards, watched going red against the real tree, one plant at a time.
 *
 * WHY THIS IS NOT A `kill-` FILE. `check-mutant-campaigns.mjs` discovers campaigns by the `kill-`
 * prefix and holds the total against `CAMPAIGN_FLOOR` in both directions, so a second file in this
 * directory under that prefix would be a second campaign to declare, and the wave has one by
 * decision: `kill-plt-mutants.mjs` carries the five invariants because they are one mechanism read
 * five ways. These seven are plants over the GUARDS rather than over the invariants, which is the
 * footing `eff71b8` already used for PLT-01's six real-tree plants, and committing them makes that
 * footing reproducible instead of a sentence in a commit message.
 *
 * IT RUNS A NULL RUN FIRST, which is what makes a red mean anything: both guards green on the
 * untouched tree, then each plant, then the inverse edit, then green again. A plant is restored by
 * the INVERSE EDIT and never by `git checkout --`, because the repair each plant sits on is itself
 * uncommitted and that command reverted a finished repair along with its plant on 2026-11-07.
 *
 * TWO OF THE SEVEN WERE WRONG FIRST AND THE GUARDS WERE RIGHT, which is the third and fourth time in
 * this wave that the explanation was the plant. The rule 4 plant wrote `void schedulerScheduleId`,
 * which is a reference and not a call, so it introduced no second producer and the rule had nothing
 * to say; it mints a `ScheduleName` and calls it now, which is what a real second producer has to do
 * because the brand is rule 3's subject. Each corrected plant carries the correction where a reader
 * meets it.
 *
 * Run:  node design/sol-build/_evidence/round-2026-11-26/plant-new-guards.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')

const PLANTS = [
  {
    guard: 'check-plugin-keys.mjs',
    rule: 'rule 1: a second copy of the tick job name',
    file: 'packages/sol/src/jobs/unpublished/tenant_scheduler_tick_job.ts',
    from: "import { SCHEDULER_TICK_JOB_NAME } from './plugin_keys.js'\n",
    to:
      "import { SCHEDULER_TICK_JOB_NAME } from './plugin_keys.js'\n" +
      "const PLANTED_NAME = 'lasagna.TenantSchedulerTick'\n" +
      'void PLANTED_NAME\n',
    expect: 'writes `lasagna.TenantSchedulerTick`',
  },
  {
    guard: 'check-plugin-keys.mjs',
    rule: 'rule 1: a second copy of the schedule id prefix, built by hand',
    file: 'packages/sol/src/jobs/unpublished/tenant_scheduler_service.ts',
    from: "import { schedulerScheduleId, schedulerJobId } from './plugin_keys.js'\n",
    to:
      "import { schedulerScheduleId, schedulerJobId } from './plugin_keys.js'\n" +
      "const PLANTED_PREFIX = 'lasagna.scheduler.'\n" +
      'void PLANTED_PREFIX\n',
    expect: 'writes `lasagna.scheduler.`',
  },
  {
    guard: 'check-plugin-keys.mjs',
    rule: 'rule 2: the tick job named by a literal of a DIFFERENT value, which rule 1 never sees',
    file: 'packages/sol/src/jobs/unpublished/tenant_scheduler_tick_job.ts',
    from: '  static options = { name: SCHEDULER_TICK_JOB_NAME, maxRetries: 3 }\n',
    to: "  static options = { name: 'lasagna.TenantSchedulerTick2', maxRetries: 3 }\n",
    expect: 'rather than the constant',
  },
  {
    guard: 'check-plugin-keys.mjs',
    rule: 'rule 3: the brand widened to string, so an unminted name reaches a schedule id',
    file: 'packages/sol/src/jobs/unpublished/plugin_keys.ts',
    from: 'export function schedulerScheduleId(name: ScheduleName): string {\n',
    to: 'export function schedulerScheduleId(name: string): string {\n',
    expect: 'its name parameter is `string` rather than `ScheduleName`',
  },
  {
    guard: 'check-plugin-keys.mjs',
    rule: 'rule 4: a second producer of a native schedule id',
    file: 'packages/sol/src/jobs/unpublished/tenant_scheduler_tick_job.ts',
    // THE FIRST VERSION OF THIS PLANT DID NOT FIRE AND THE GUARD WAS RIGHT. It wrote
    // `void schedulerScheduleId`, which is a reference and not a call, and rule 4 looks for a CALL
    // because a module that imports a builder without calling it produces no id. So the plant was
    // testing nothing, which is the third time in this wave that a plant and not a guard was the
    // explanation. It mints a `ScheduleName` and calls it now, which is what a real second producer
    // would have to do, since the brand is rule 3's subject.
    from: '    const { scheduleName } = this.payload\n',
    to:
      '    const { scheduleName } = this.payload\n' +
      "    const { scheduleName: mint } = await import('../../sdk/brands.js')\n" +
      '    void schedulerScheduleId(mint(scheduleName))\n',
    expect: 'calls `schedulerScheduleId`',
    extra: {
      file: 'packages/sol/src/jobs/unpublished/tenant_scheduler_tick_job.ts',
      from: "import { SCHEDULER_TICK_JOB_NAME } from './plugin_keys.js'\n",
      to: "import { SCHEDULER_TICK_JOB_NAME, schedulerScheduleId } from './plugin_keys.js'\n",
    },
  },
  {
    guard: 'check-no-silent-catch.mjs',
    rule: 'rule 2: an answering catch made silent, on the seam F26 repaired',
    file: 'packages/sol/src/sdk/hook_registry.ts',
    from: "        if (phase === 'before') throw error\n        await this.#logAfterFailure(phase, event, error, plugin)\n",
    to: '        void error\n',
    expect: 'catches and neither rethrows nor makes the failure observable',
  },
  {
    guard: 'check-no-silent-catch.mjs',
    rule: 'rule 2: a NEW silent catch on a seam, which is the shape the row was awaited for',
    file: 'packages/sol/src/plugin/define_plugin.ts',
    from: '      await this.#runHook(\'boot\', spec.boot)\n',
    to: "      try {\n        await this.#runHook('boot', spec.boot)\n      } catch {}\n",
    expect: 'catches and neither rethrows nor makes the failure observable',
  },
]

const run = (guard) => {
  const out = spawnSync(process.execPath, [join(ROOT, 'scripts', guard)], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return { status: out.status, text: `${out.stdout ?? ''}${out.stderr ?? ''}` }
}

// The null run: both guards green before anything is planted, which is what makes a red meaningful.
let failures = 0
for (const guard of ['check-plugin-keys.mjs', 'check-no-silent-catch.mjs']) {
  const before = run(guard)
  console.log(`NULL  ${guard}  ${before.status === 0 ? 'green' : `RED ALREADY (${before.status})`}`)
  if (before.status !== 0) {
    failures += 1
    console.log(before.text.split('\n').slice(-6).join('\n'))
  }
}

for (const plant of PLANTS) {
  const abs = join(ROOT, plant.file)
  const original = readFileSync(abs, 'utf8')
  if (original.split(plant.from).length - 1 !== 1) {
    console.log(`SKIP  ${plant.rule}  (anchor not unique in ${plant.file})`)
    failures += 1
    continue
  }
  let planted = original.replace(plant.from, plant.to)
  // A plant may need two edits in one file, which the import-plus-call-site one does. Both are held
  // to exactly one occurrence for the same reason as the first.
  if (plant.extra !== undefined) {
    if (planted.split(plant.extra.from).length - 1 !== 1) {
      console.log(`SKIP  ${plant.rule}  (extra anchor not unique)`)
      failures += 1
      continue
    }
    planted = planted.replace(plant.extra.from, plant.extra.to)
  }
  writeFileSync(abs, planted, 'utf8')
  const result = run(plant.guard)
  // The inverse edit, not `git checkout --`: the repair this plant sits on is uncommitted, and that
  // command reverted a finished repair along with its plant on 2026-11-07.
  writeFileSync(abs, original, 'utf8')
  const after = run(plant.guard)
  const red = result.status === 1 && result.text.includes(plant.expect)
  const restored = after.status === 0
  if (!red || !restored) failures += 1
  console.log(
    `${red && restored ? 'RED   ' : 'FAIL  '}${plant.rule}` +
      `${red ? '' : `  [exit ${result.status}, did not name ${JSON.stringify(plant.expect)}]`}` +
      `${restored ? '' : '  [DID NOT RESTORE]'}`
  )
  if (!red) console.log(result.text.split('\n').slice(-5).join('\n'))
}

console.log(`\n${PLANTS.length} plant(s), ${failures} problem(s)`)
process.exit(failures === 0 ? 0 : 1)
