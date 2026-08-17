/**
 * `npm run bench:load -- --self-test`
 *
 * A benchmark harness has no test suite watching it, and this one does arithmetic
 * that silently decides what every future number means: which stage a slot belongs
 * to, when it was due, and how far behind the pool actually ran. A bug there does
 * not crash. It produces a tidy distribution of the wrong thing.
 *
 * So the pacer takes its clock and its sleep as parameters, and this drives it with
 * a fake pair. The last case is the one that matters: it makes the load slow on
 * purpose and requires the debt to be REPORTED. A generator that hid it would sail
 * through the first two cases.
 *
 * The same shape as `check-contributing-gates --self-test`: exits non-zero and says
 * which assertion failed.
 */
import { runLoad, plannedRequests, slotAt, type LoadStage } from './rps_profile.js'
import { composeFaults } from './fault_profile.js'

const failures: string[] = []
const check = (ok: boolean, what: string) => {
  if (!ok) failures.push(what)
}

const STAGES: readonly LoadStage[] = [
  { label: 'warm', rps: 2, seconds: 2 },
  { label: 'peak', rps: 4, seconds: 2 },
]

/** A clock the run drives itself: sleeping IS the passage of time. */
function fakeClock() {
  let t = 0
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += Math.max(0, ms)
    },
    advance: (ms: number) => {
      t += ms
    },
  }
}

async function scheduleIsArithmetic(): Promise<void> {
  check(plannedRequests(STAGES) === 12, 'plannedRequests: 2*2 + 4*2 should be 12')
  check(slotAt(STAGES, 0)?.dueMs === 0, 'slot 0 is due immediately')
  check(slotAt(STAGES, 1)?.dueMs === 500, 'slot 1 of a 2rps stage is due at 500ms')
  check(slotAt(STAGES, 4)?.stageIndex === 1, 'slot 4 is the first of the second stage')
  check(slotAt(STAGES, 4)?.dueMs === 2000, 'the second stage starts when the first ends')
  check(slotAt(STAGES, 5)?.dueMs === 2250, 'slot 1 of a 4rps stage is 250ms into it')
  check(slotAt(STAGES, 12) === null, 'a slot past the profile has no schedule')
}

async function everySlotRunsOnce(): Promise<void> {
  const clock = fakeClock()
  const seen: number[] = []
  const result = await runLoad({
    stages: STAGES,
    workers: 1,
    now: clock.now,
    sleep: clock.sleep,
    issue: async (slot) => {
      seen.push(slot)
      return { ok: true, status: 200, latencyNs: 1 }
    },
  })

  check(result.sent === 12, `sent should be 12, got ${result.sent}`)
  check(result.ok === 12, `ok should be 12, got ${result.ok}`)
  check(new Set(seen).size === 12, 'every slot issued exactly once')
  check(result.stages[0]!.sent === 4, `warm should hold 4 slots, got ${result.stages[0]!.sent}`)
  check(result.stages[1]!.sent === 8, `peak should hold 8 slots, got ${result.stages[1]!.sent}`)
  check(result.statusHistogram[200] === 12, 'the histogram counts every answer')
  check(
    result.scheduleDebtMs.every((d) => d < 1),
    'an instant service should leave no schedule debt'
  )
}

async function fallingBehindIsReported(): Promise<void> {
  const clock = fakeClock()
  const result = await runLoad({
    stages: STAGES,
    workers: 1,
    now: clock.now,
    sleep: clock.sleep,
    // Each request eats two seconds of the run: one worker cannot hold 4rps.
    issue: async () => {
      clock.advance(2000)
      return { ok: true, status: 200, latencyNs: 2_000_000_000 }
    },
  })

  const worst = Math.max(...result.scheduleDebtMs)
  check(result.sent === 12, 'a saturated pool still issues every slot, just late')
  check(worst > 1000, `the debt must be reported, got a max of ${worst}ms`)
}

async function faultsOpenAndCloseOnce(): Promise<void> {
  let started = 0
  let stopped = 0
  const timeline = composeFaults([
    {
      label: 'redis',
      atSeconds: 1,
      durationSeconds: 1,
      start: () => {
        started++
      },
      stop: () => {
        stopped++
      },
    },
  ])

  await timeline.tick(0)
  check(started === 0, 'a window before its time has not started')
  check(timeline.labelAt(0) === null, 'no window covers the start')
  await timeline.tick(1000)
  await timeline.tick(1200)
  check(started === 1, 'a window starts once, not once per tick')
  check(timeline.labelAt(1200) === 'redis', 'a sample inside the window is labelled')
  await timeline.tick(2000)
  check(stopped === 1, 'the window closes when it expires')
  await timeline.settle()
  check(stopped === 1, 'settle does not close an already-closed window twice')
  check(timeline.log.length === 2, `the log records both events, got ${timeline.log.length}`)
}

async function settleClosesAnOpenWindow(): Promise<void> {
  let stopped = 0
  const timeline = composeFaults([
    {
      label: 'pg',
      atSeconds: 0,
      durationSeconds: 60,
      start: () => {},
      stop: () => {
        stopped++
      },
    },
  ])
  await timeline.tick(0)
  await timeline.settle()
  check(stopped === 1, 'a run that ends mid-fault must still put the container back')
}

async function settleLeavesUnopenedWindowsAlone(): Promise<void> {
  let stopped = 0
  const timeline = composeFaults([
    {
      label: 'pg',
      atSeconds: 99,
      durationSeconds: 1,
      start: () => {},
      stop: () => {
        stopped++
      },
    },
  ])
  await timeline.settle()
  // `stop` is `docker start`. Calling it for a fault that never ran would start a
  // container this run never stopped, which is a side effect on someone else's box.
  check(stopped === 0, 'a window that never opened is never stopped')
}

for (const scenario of [
  scheduleIsArithmetic,
  everySlotRunsOnce,
  fallingBehindIsReported,
  faultsOpenAndCloseOnce,
  settleClosesAnOpenWindow,
  settleLeavesUnopenedWindowsAlone,
]) {
  await scenario()
}

if (failures.length > 0) {
  console.error('bench:load --self-test: FAIL')
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log('bench:load --self-test: OK (schedule, pacing, debt reporting, fault sequencing)')
